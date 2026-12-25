import { Controller, Delete, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Response } from 'express';
import {
  changePasswordSchema, googleLoginSchema, loginSchema, otpSchema, phoneOtpRequestSchema, phoneOtpVerifySchema,
  registerCustomerSchema, registerDealerSchema, registerVendorSchema, requestOtpSchema, resetPasswordSchema, verifyOtpSchema,
  emailSchema,
} from '@vivahaa/shared';
import { z } from 'zod';
import { AppConfig } from '../../config/app-config';
import { ClientInfo, CurrentUser, Public, type AuthUser, type AuthedRequest, type ClientMeta } from '../../common/decorators';
import { randomToken } from '../../common/crypto';
import { ApiZodBody, ZBody } from '../../common/zod';
import { AuthService, type IssuedSession } from './auth.service';
import { COOKIE_ACCESS, COOKIE_CSRF, COOKIE_REFRESH } from './guards';

const STRICT = { default: { limit: 10, ttl: 60_000 } };
const OTP_LIMIT = { default: { limit: 5, ttl: 60_000 } };

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly config: AppConfig) {}

  private base(): CookieOptions {
    return { httpOnly: true, secure: this.config.env.COOKIE_SECURE, sameSite: 'lax', domain: this.config.env.COOKIE_DOMAIN };
  }

  private setSessionCookies(res: Response, s: IssuedSession) {
    res.cookie(COOKIE_ACCESS, s.accessToken, { ...this.base(), path: '/', maxAge: 15 * 60_000 });
    res.cookie(COOKIE_REFRESH, s.refreshToken, {
      ...this.base(),
      path: '/api/v1/auth',
      ...(s.rememberMe ? { maxAge: s.refreshExpiresAt.getTime() - Date.now() } : {}),
    });
    res.cookie(COOKIE_CSRF, s.csrfToken, { ...this.base(), httpOnly: false, path: '/' });
  }

  private clearCookies(res: Response) {
    res.clearCookie(COOKIE_ACCESS, { ...this.base(), path: '/' });
    res.clearCookie(COOKIE_REFRESH, { ...this.base(), path: '/api/v1/auth' });
  }

  private respond(res: Response, s: IssuedSession) {
    this.setSessionCookies(res, s);
    return { user: s.user, csrfToken: s.csrfToken };
  }

  /** Issues the CSRF cookie the web app echoes in the x-csrf-token header. */
  @Public()
  @Get('csrf')
  csrf(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const existing = req.cookies?.[COOKIE_CSRF] as string | undefined;
    const token = existing && existing.length >= 24 ? existing : randomToken(24);
    res.cookie(COOKIE_CSRF, token, { ...this.base(), httpOnly: false, path: '/' });
    return { csrfToken: token };
  }

  @Public()
  @Get('options')
  options() {
    return this.auth.authOptions();
  }

  @Public()
  @Throttle(STRICT)
  @Post('register/customer')
  @ApiZodBody(registerCustomerSchema)
  async registerCustomer(@ZBody(registerCustomerSchema) body: z.infer<typeof registerCustomerSchema>, @ClientInfo() meta: ClientMeta, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.auth.registerCustomer(body, meta));
  }

  @Public()
  @Throttle(STRICT)
  @Post('register/vendor')
  @ApiZodBody(registerVendorSchema)
  async registerVendor(@ZBody(registerVendorSchema) body: z.infer<typeof registerVendorSchema>, @ClientInfo() meta: ClientMeta, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.auth.registerBusiness('VENDOR', body, meta));
  }

  @Public()
  @Throttle(STRICT)
  @Post('register/dealer')
  @ApiZodBody(registerDealerSchema)
  async registerDealer(@ZBody(registerDealerSchema) body: z.infer<typeof registerDealerSchema>, @ClientInfo() meta: ClientMeta, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.auth.registerBusiness('DEALER', body, meta));
  }

  @Public()
  @Throttle(STRICT)
  @HttpCode(200)
  @Post('login')
  @ApiZodBody(loginSchema)
  async login(@ZBody(loginSchema) body: z.infer<typeof loginSchema>, @ClientInfo() meta: ClientMeta, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.auth.login(body.email, body.password, body.rememberMe, meta));
  }

  @Public()
  @Throttle(STRICT)
  @HttpCode(200)
  @Post('google')
  @ApiZodBody(googleLoginSchema)
  async google(@ZBody(googleLoginSchema) body: z.infer<typeof googleLoginSchema>, @ClientInfo() meta: ClientMeta, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.auth.googleLogin(body.credential, body.intent, body.acceptTerms, meta));
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  @Post('refresh')
  async refresh(@Req() req: AuthedRequest, @ClientInfo() meta: ClientMeta, @Res({ passthrough: true }) res: Response) {
    try {
      return this.respond(res, await this.auth.refresh(req.cookies?.[COOKIE_REFRESH], meta));
    } catch (e) {
      this.clearCookies(res);
      throw e;
    }
  }

  @Public()
  @HttpCode(200)
  @Post('logout')
  async logout(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.user?.sessionId, req.cookies?.[COOKIE_REFRESH]);
    this.clearCookies(res);
    return { ok: true };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @Get('ws-token')
  async wsToken(@CurrentUser() user: AuthUser) {
    return { token: await this.auth.wsToken(user.id) };
  }

  @Get('sessions')
  sessions(@CurrentUser() user: AuthUser) {
    return this.auth.listSessions(user.id, user.sessionId);
  }

  @Delete('sessions/:id')
  async revokeSession(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const sessions = await this.auth.listSessions(user.id, user.sessionId);
    if (sessions.some((s) => s.id === id)) await this.auth.logout(id);
    return { ok: true };
  }

  @Public()
  @Throttle(OTP_LIMIT)
  @HttpCode(200)
  @Post('otp/request')
  @ApiZodBody(requestOtpSchema)
  requestOtp(@ZBody(requestOtpSchema) body: z.infer<typeof requestOtpSchema>, @Req() req: AuthedRequest) {
    return this.auth.requestEmailOtp(body.email, body.purpose, req.user?.id);
  }

  /** Email OTP sign-in, or email verification for the signed-in user. */
  @Public()
  @Throttle(OTP_LIMIT)
  @HttpCode(200)
  @Post('otp/verify')
  @ApiZodBody(verifyOtpSchema)
  async verifyOtp(@ZBody(verifyOtpSchema) body: z.infer<typeof verifyOtpSchema>, @Req() req: AuthedRequest, @ClientInfo() meta: ClientMeta, @Res({ passthrough: true }) res: Response) {
    if (body.purpose === 'VERIFY_EMAIL') {
      if (!req.user) return { verified: false, message: 'Sign in to verify your email.' };
      return this.auth.verifyEmail(req.user.id, body.email, body.code);
    }
    if (body.purpose === 'LOGIN') return this.respond(res, await this.auth.loginWithEmailOtp(body.email, body.code, meta));
    return { message: 'Use /auth/password/reset to reset a password.' };
  }

  @Public()
  @Throttle(OTP_LIMIT)
  @HttpCode(200)
  @Post('password/forgot')
  @ApiZodBody(z.object({ email: emailSchema }))
  forgot(@ZBody(z.object({ email: emailSchema })) body: { email: string }) {
    return this.auth.requestEmailOtp(body.email, 'RESET_PASSWORD');
  }

  @Public()
  @Throttle(OTP_LIMIT)
  @HttpCode(200)
  @Post('password/reset')
  @ApiZodBody(resetPasswordSchema)
  reset(@ZBody(resetPasswordSchema) body: z.infer<typeof resetPasswordSchema>, @ClientInfo() meta: ClientMeta) {
    return this.auth.resetPassword(body.email, body.code, body.newPassword, meta);
  }

  @Throttle(STRICT)
  @HttpCode(200)
  @Post('password/change')
  @ApiZodBody(changePasswordSchema)
  change(@CurrentUser() user: AuthUser, @ZBody(changePasswordSchema) body: z.infer<typeof changePasswordSchema>, @ClientInfo() meta: ClientMeta) {
    return this.auth.changePassword(user.id, user.sessionId, body.currentPassword, body.newPassword, meta);
  }

  @Public()
  @Throttle(OTP_LIMIT)
  @HttpCode(200)
  @Post('phone/otp/request')
  @ApiZodBody(phoneOtpRequestSchema)
  phoneRequest(@ZBody(phoneOtpRequestSchema) body: z.infer<typeof phoneOtpRequestSchema>) {
    return this.auth.requestPhoneOtp(body.mobile);
  }

  @Public()
  @Throttle(OTP_LIMIT)
  @HttpCode(200)
  @Post('phone/otp/verify')
  @ApiZodBody(phoneOtpVerifySchema)
  async phoneVerify(@ZBody(phoneOtpVerifySchema) body: z.infer<typeof phoneOtpVerifySchema>, @ClientInfo() meta: ClientMeta, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.auth.loginWithPhoneOtp(body.mobile, body.code, meta));
  }
}

export { otpSchema };
