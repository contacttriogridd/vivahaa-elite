import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Put, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { PROFILE_SECTION_ORDER, privacySchema, type ProfileSection } from '@vivahaa/shared';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../../common/decorators';
import { ApiZodBody, ZBody } from '../../common/zod';
import { biodataPdf } from './biodata-pdf';
import { projectProfile } from './projection';
import { ProfilesService } from './profiles.service';

export const UPLOAD = FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 10 } });
type Multipart = { buffer: Buffer; originalname: string; size: number } | undefined;
const requireFile = (f: Multipart) => {
  if (!f) throw new BadRequestException({ message: 'Choose a file to upload.', fieldErrors: { file: 'No file received' } });
  return f;
};

const verificationSchema = z.object({
  type: z.enum(['ID_DOCUMENT', 'EDUCATION', 'INCOME', 'DIVORCE_DECREE']),
  documentType: z.string().max(40).optional(),
});
const hideSchema = z.object({ hidden: z.boolean() });

const sendPdf = (res: Response, pdf: Buffer, name: string) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(pdf);
};

@ApiTags('Profiles')
@Roles('CUSTOMER')
@Controller('profiles')
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.profiles.getOwn(user.id);
  }

  /** Saves one step of the profile wizard. Body shape depends on the section (see shared PROFILE_SECTIONS). */
  @Put('me/sections/:section')
  saveSection(@CurrentUser() user: AuthUser, @Param('section') section: string, @Body() body: unknown) {
    if (!PROFILE_SECTION_ORDER.includes(section as ProfileSection)) throw new BadRequestException('Unknown profile section');
    return this.profiles.saveSection(user.id, section as ProfileSection, body);
  }

  @Post('me/submit')
  @HttpCode(200)
  submit(@CurrentUser() user: AuthUser) {
    return this.profiles.submit(user.id);
  }

  @Get('me/privacy')
  privacy(@CurrentUser() user: AuthUser) {
    return this.profiles.getPrivacy(user.id);
  }

  @Put('me/privacy')
  @ApiZodBody(privacySchema)
  updatePrivacy(@CurrentUser() user: AuthUser, @ZBody(privacySchema) body: z.infer<typeof privacySchema>) {
    return this.profiles.updatePrivacy(user.id, body);
  }

  @Post('me/visibility')
  @HttpCode(200)
  @ApiZodBody(hideSchema)
  hide(@CurrentUser() user: AuthUser, @ZBody(hideSchema) body: z.infer<typeof hideSchema>) {
    return this.profiles.setHidden(user.id, body.hidden);
  }

  @Post('me/photos')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UPLOAD)
  addPhoto(@CurrentUser() user: AuthUser, @UploadedFile() file: Multipart) {
    return this.profiles.addPhoto(user.id, requireFile(file));
  }

  @Patch('me/photos/:id/primary')
  primary(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.profiles.setPrimaryPhoto(user.id, id);
  }

  @Delete('me/photos/:id')
  deletePhoto(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.profiles.deletePhoto(user.id, id);
  }

  @Post('me/verifications')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UPLOAD)
  addVerification(@CurrentUser() user: AuthUser, @UploadedFile() file: Multipart, @ZBody(verificationSchema) body: z.infer<typeof verificationSchema>) {
    return this.profiles.addVerification(user.id, body.type, body.documentType, requireFile(file));
  }

  @Post('me/horoscope-document')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UPLOAD)
  horoscopeDoc(@CurrentUser() user: AuthUser, @UploadedFile() file: Multipart) {
    return this.profiles.setHoroscopeDocument(user.id, requireFile(file));
  }

  @Get('me/viewers')
  viewers(@CurrentUser() user: AuthUser) {
    return this.profiles.viewers(user.id);
  }

  @Get('me/biodata.pdf')
  async ownPdf(@CurrentUser() user: AuthUser, @Res() res: Response) {
    const p = await this.profiles.ownRow(user.id);
    const projected = projectProfile({ profile: p as never, photos: [], ctx: { isPaid: true, interestAccepted: true } });
    sendPdf(res, await biodataPdf(projected, p.user.fullName), `biodata-${p.profileCode}`);
  }

  @Get(':id')
  view(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.profiles.view(user.id, id);
  }

  @Post(':id/contact')
  @HttpCode(200)
  contact(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.profiles.contact(user.id, id);
  }

  @Get(':id/biodata.pdf')
  async pdf(@CurrentUser() user: AuthUser, @Param('id') id: string, @Res() res: Response) {
    const { profile } = await this.profiles.view(user.id, id);
    sendPdf(res, await biodataPdf(profile, user.fullName), `biodata-${profile.profileCode}`);
  }
}

@Module({ controllers: [ProfilesController], providers: [ProfilesService], exports: [ProfilesService] })
export class ProfilesModule {}
