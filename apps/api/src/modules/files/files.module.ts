import { Controller, Get, Global, Module, Param, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../../common/decorators';
import { FilesService } from './files.service';

@ApiTags('Files')
@SkipThrottle()
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Public()
  @Get('public/:id')
  async publicFile(@Param('id') id: string, @Res() res: Response) {
    const file = await this.files.getForServing(id, 'public');
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    (await this.files.read(file)).pipe(res);
  }

  /** Private files: only reachable through a short-lived HMAC-signed URL issued by an authorised API response. */
  @Public()
  @Get(':id')
  async signedFile(@Param('id') id: string, @Query('exp') exp: string, @Query('sig') sig: string, @Res() res: Response) {
    if (!this.files.verifySignature(id, Number(exp), sig)) {
      res.status(403).json({ statusCode: 403, message: 'This link has expired.' });
      return;
    }
    const file = await this.files.getForServing(id, 'signed');
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', file.mimeType === 'application/pdf' ? 'inline' : 'inline');
    (await this.files.read(file)).pipe(res);
  }
}

@Global()
@Module({ controllers: [FilesController], providers: [FilesService], exports: [FilesService] })
export class FilesModule {}
