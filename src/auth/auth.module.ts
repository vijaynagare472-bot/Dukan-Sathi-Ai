import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { FirebaseService, FirebaseTokenVerifier } from './firebase.service';
import { GoogleAuthService, GoogleTokenVerifier } from './google.service';
import { AuditModule } from '../common/audit/audit.module';
import { getJwtSecret } from '../common/config/jwt-secret';

@Module({
  imports: [
    PassportModule,
    AuditModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: getJwtSecret(config),
        signOptions: { expiresIn: config.get<string>('JWT_EXPIRES_IN', '15m') as never },
      }),
    }),
  ],
  providers: [
    AuthService,
    JwtStrategy,
    FirebaseService,
    { provide: FirebaseTokenVerifier, useExisting: FirebaseService },
    GoogleAuthService,
    { provide: GoogleTokenVerifier, useExisting: GoogleAuthService },
  ],
  controllers: [AuthController],
  exports: [JwtModule, AuthService, FirebaseService],
})
export class AuthModule {}
