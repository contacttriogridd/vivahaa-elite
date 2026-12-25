import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthGuard, CsrfGuard, PermissionsGuard, RolesGuard } from './guards';
import { SessionCache } from './session-cache';

@Global()
@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [AuthService, SessionCache, AuthGuard, CsrfGuard, RolesGuard, PermissionsGuard],
  exports: [AuthService, SessionCache, JwtModule, AuthGuard, CsrfGuard, RolesGuard, PermissionsGuard],
})
export class AuthModule {}
