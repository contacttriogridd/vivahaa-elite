import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { FilePurpose, FileVisibility, StoredFile } from '@prisma/client';
import { createReadStream, promises as fs } from 'fs';
import { Socket } from 'net';
import * as path from 'path';
import sharp from 'sharp';
import { Readable } from 'stream';
import { AppConfig } from '../../config/app-config';
import { hmacSha256Hex, randomToken, safeEqual, sha256 } from '../../common/crypto';
import { PrismaService } from '../../common/prisma.service';

export interface UploadedBlob {
  buffer: Buffer;
  originalname?: string;
  size: number;
}

type Kind = 'jpeg' | 'png' | 'webp' | 'pdf';

/** Identify content by magic bytes, never by the client-supplied name or MIME type. */
export function sniff(buf: Buffer): Kind | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  if (buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'pdf';
  return null;
}

const RULES: Record<FilePurpose, { kinds: Kind[]; maxBytes: number; visibility: FileVisibility; image: boolean; scan: boolean; maxDim?: number }> = {
  PROFILE_PHOTO: { kinds: ['jpeg', 'png', 'webp'], maxBytes: 8 << 20, visibility: 'PRIVATE', image: true, scan: false, maxDim: 1600 },
  VERIFICATION_DOC: { kinds: ['jpeg', 'png', 'webp', 'pdf'], maxBytes: 10 << 20, visibility: 'PRIVATE', image: false, scan: true },
  HOROSCOPE: { kinds: ['jpeg', 'png', 'webp', 'pdf'], maxBytes: 10 << 20, visibility: 'PRIVATE', image: false, scan: true },
  BUSINESS_LOGO: { kinds: ['jpeg', 'png', 'webp'], maxBytes: 4 << 20, visibility: 'PUBLIC', image: true, scan: false, maxDim: 600 },
  BUSINESS_COVER: { kinds: ['jpeg', 'png', 'webp'], maxBytes: 8 << 20, visibility: 'PUBLIC', image: true, scan: false, maxDim: 2000 },
  PORTFOLIO: { kinds: ['jpeg', 'png', 'webp'], maxBytes: 8 << 20, visibility: 'PUBLIC', image: true, scan: false, maxDim: 2000 },
  PRODUCT_IMAGE: { kinds: ['jpeg', 'png', 'webp'], maxBytes: 6 << 20, visibility: 'PUBLIC', image: true, scan: false, maxDim: 1400 },
  MESSAGE_ATTACHMENT: { kinds: ['jpeg', 'png', 'webp'], maxBytes: 6 << 20, visibility: 'PRIVATE', image: true, scan: false, maxDim: 1600 },
  CMS_IMAGE: { kinds: ['jpeg', 'png', 'webp'], maxBytes: 8 << 20, visibility: 'PUBLIC', image: true, scan: false, maxDim: 2400 },
  QUOTATION_PDF: { kinds: ['pdf'], maxBytes: 10 << 20, visibility: 'PRIVATE', image: false, scan: false },
  INVOICE_PDF: { kinds: ['pdf'], maxBytes: 10 << 20, visibility: 'PRIVATE', image: false, scan: false },
  DATA_EXPORT: { kinds: [], maxBytes: 50 << 20, visibility: 'PRIVATE', image: false, scan: false },
};

const MIME: Record<Kind | 'webp-out', string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf', 'webp-out': 'image/webp' };

@Injectable()
export class FilesService {
  private readonly logger = new Logger('Files');
  private readonly root: string;

  constructor(private readonly prisma: PrismaService, private readonly config: AppConfig) {
    this.root = path.resolve(config.env.STORAGE_LOCAL_DIR);
  }

  async store(ownerId: string | null, purpose: FilePurpose, blob: UploadedBlob): Promise<StoredFile> {
    const rule = RULES[purpose];
    if (!blob?.buffer?.length) throw new BadRequestException({ message: 'Choose a file to upload.', fieldErrors: { file: 'No file received' } });
    if (blob.size > rule.maxBytes) throw new BadRequestException({ message: `File is too large (max ${Math.round(rule.maxBytes / 1048576)} MB).`, fieldErrors: { file: 'Too large' } });
    const kind = sniff(blob.buffer);
    if (!kind || !rule.kinds.includes(kind)) {
      throw new BadRequestException({ message: `Unsupported file. Allowed: ${rule.kinds.join(', ').toUpperCase()}.`, fieldErrors: { file: 'That does not look like a valid file of an allowed type' } });
    }

    let data = blob.buffer;
    let mimeType = MIME[kind];
    let width: number | undefined;
    let height: number | undefined;
    if (rule.image) {
      // Re-encode: removes EXIF/GPS metadata, normalises orientation, defeats polyglot files.
      try {
        const out = await sharp(blob.buffer, { failOn: 'error', limitInputPixels: 40_000_000 })
          .rotate()
          .resize({ width: rule.maxDim, height: rule.maxDim, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer({ resolveWithObject: true });
        data = out.data;
        width = out.info.width;
        height = out.info.height;
        mimeType = MIME['webp-out'];
      } catch {
        throw new BadRequestException({ message: 'That image could not be read.', fieldErrors: { file: 'Could not read that image' } });
      }
    }

    let scanStatus: StoredFile['scanStatus'] = rule.scan ? 'PENDING' : 'NOT_REQUIRED';
    if (rule.scan && this.config.env.CLAMAV_HOST) {
      const verdict = await this.clamScan(data);
      if (verdict === 'INFECTED') throw new BadRequestException({ message: 'This file failed our security scan and was rejected.', fieldErrors: { file: 'Rejected by virus scan' } });
      scanStatus = verdict;
    }

    const ext = mimeType === 'application/pdf' ? 'pdf' : mimeType.split('/')[1];
    const storageKey = `${purpose.toLowerCase()}/${new Date().toISOString().slice(0, 7)}/${randomToken(18)}.${ext}`;
    await this.write(storageKey, data);
    return this.prisma.storedFile.create({
      data: {
        ownerId,
        purpose,
        visibility: rule.visibility,
        storageKey,
        mimeType,
        sizeBytes: data.length,
        width,
        height,
        sha256: sha256(data),
        scanStatus,
        originalName: blob.originalname?.slice(0, 200),
      },
    });
  }

  /** Stores generated content (PDFs, exports) produced by the server itself. */
  async storeGenerated(ownerId: string | null, purpose: FilePurpose, data: Buffer, mimeType: string, ext: string): Promise<StoredFile> {
    const storageKey = `${purpose.toLowerCase()}/${new Date().toISOString().slice(0, 7)}/${randomToken(18)}.${ext}`;
    await this.write(storageKey, data);
    return this.prisma.storedFile.create({
      data: { ownerId, purpose, visibility: 'PRIVATE', storageKey, mimeType, sizeBytes: data.length, sha256: sha256(data), scanStatus: 'NOT_REQUIRED' },
    });
  }

  private async write(key: string, data: Buffer) {
    if (this.config.env.STORAGE_DRIVER === 's3') return this.s3Put(key, data);
    if (this.config.env.STORAGE_DRIVER === 'db') {
      await this.prisma.storedBlob.create({ data: { key, data: new Uint8Array(data) } });
      return;
    }
    const full = this.safePath(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data, { flag: 'wx' });
  }

  async read(file: StoredFile): Promise<Readable> {
    if (this.config.env.STORAGE_DRIVER === 's3') return this.s3Get(file.storageKey);
    if (this.config.env.STORAGE_DRIVER === 'db') {
      const blob = await this.prisma.storedBlob.findUnique({ where: { key: file.storageKey } });
      if (!blob) throw new NotFoundException('File not found.');
      return Readable.from([Buffer.from(blob.data)]);
    }
    return createReadStream(this.safePath(file.storageKey));
  }

  async remove(fileId: string) {
    const file = await this.prisma.storedFile.findUnique({ where: { id: fileId } });
    if (!file) return;
    await this.prisma.storedFile.update({ where: { id: fileId }, data: { deletedAt: new Date() } });
    try {
      if (this.config.env.STORAGE_DRIVER === 's3') await this.s3Delete(file.storageKey);
      else if (this.config.env.STORAGE_DRIVER === 'db') await this.prisma.storedBlob.deleteMany({ where: { key: file.storageKey } });
      else await fs.unlink(this.safePath(file.storageKey));
    } catch (e) {
      this.logger.warn(`Could not delete blob ${file.storageKey}: ${(e as Error).message}`);
    }
  }

  private safePath(key: string) {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new BadRequestException('Invalid storage key');
    return full;
  }

  // ── URLs ──────────────────────────────────────────────────────────────────

  /** Public files get a stable URL; private files a signed URL valid for `ttlSeconds`. */
  urlFor(file: Pick<StoredFile, 'id' | 'visibility'> | null | undefined, ttlSeconds = 900): string | null {
    if (!file) return null;
    if (file.visibility === 'PUBLIC') return `/api/v1/files/public/${file.id}`;
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    return `/api/v1/files/${file.id}?exp=${exp}&sig=${this.sign(file.id, exp)}`;
  }

  sign(id: string, exp: number) {
    return hmacSha256Hex(this.config.env.FILE_URL_SECRET, `${id}:${exp}`).slice(0, 40);
  }

  verifySignature(id: string, exp: number, sig: string) {
    return Number.isFinite(exp) && exp * 1000 > Date.now() && typeof sig === 'string' && safeEqual(sig, this.sign(id, exp));
  }

  async getForServing(id: string, mode: 'public' | 'signed') {
    const file = await this.prisma.storedFile.findUnique({ where: { id } });
    if (!file || file.deletedAt) throw new NotFoundException('File not found');
    if (mode === 'public' && file.visibility !== 'PUBLIC') throw new NotFoundException('File not found');
    if (file.scanStatus === 'INFECTED') throw new NotFoundException('File not found');
    return file;
  }

  // ── ClamAV (clamd INSTREAM) ───────────────────────────────────────────────

  private clamScan(data: Buffer): Promise<'CLEAN' | 'INFECTED' | 'ERROR'> {
    const { CLAMAV_HOST, CLAMAV_PORT } = this.config.env;
    return new Promise((resolve) => {
      const socket = new Socket();
      let reply = '';
      const done = (v: 'CLEAN' | 'INFECTED' | 'ERROR') => {
        socket.destroy();
        resolve(v);
      };
      socket.setTimeout(20_000, () => done('ERROR'));
      socket.on('error', () => done('ERROR'));
      socket.on('data', (d) => (reply += d.toString()));
      socket.on('end', () => done(/FOUND/.test(reply) ? 'INFECTED' : /OK/.test(reply) ? 'CLEAN' : 'ERROR'));
      socket.connect(CLAMAV_PORT, CLAMAV_HOST!, () => {
        socket.write('zINSTREAM\0');
        const chunk = 64 * 1024;
        for (let i = 0; i < data.length; i += chunk) {
          const part = data.subarray(i, i + chunk);
          const len = Buffer.alloc(4);
          len.writeUInt32BE(part.length);
          socket.write(len);
          socket.write(part);
        }
        socket.write(Buffer.alloc(4));
      });
    });
  }

  // ── S3 (loaded lazily so local development needs no AWS SDK configuration) ──

  private s3?: { client: unknown; mod: typeof import('@aws-sdk/client-s3') };
  private async s3Client() {
    if (!this.s3) {
      const mod = await import('@aws-sdk/client-s3');
      const e = this.config.env;
      const client = new mod.S3Client({
        region: e.S3_REGION,
        endpoint: e.S3_ENDPOINT,
        forcePathStyle: !!e.S3_ENDPOINT,
        credentials: e.S3_ACCESS_KEY_ID ? { accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY ?? '' } : undefined,
      });
      this.s3 = { client, mod };
    }
    return this.s3 as { client: import('@aws-sdk/client-s3').S3Client; mod: typeof import('@aws-sdk/client-s3') };
  }
  private async s3Put(key: string, data: Buffer) {
    const { client, mod } = await this.s3Client();
    await client.send(new mod.PutObjectCommand({ Bucket: this.config.env.S3_BUCKET, Key: key, Body: data, ServerSideEncryption: 'AES256' }));
  }
  private async s3Get(key: string): Promise<Readable> {
    const { client, mod } = await this.s3Client();
    const out = await client.send(new mod.GetObjectCommand({ Bucket: this.config.env.S3_BUCKET, Key: key }));
    return out.Body as Readable;
  }
  private async s3Delete(key: string) {
    const { client, mod } = await this.s3Client();
    await client.send(new mod.DeleteObjectCommand({ Bucket: this.config.env.S3_BUCKET, Key: key }));
  }
}
