import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';

export interface VerifiedGoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  givenName?: string;
  familyName?: string;
  picture?: string;
}

export abstract class GoogleTokenVerifier {
  abstract verify(idToken: string): Promise<VerifiedGoogleProfile>;
}

@Injectable()
export class GoogleAuthService extends GoogleTokenVerifier {
  private readonly client = new OAuth2Client();
  private readonly audiences: string[];

  constructor(config: ConfigService) {
    super();
    const raw = (config.get<string>('GOOGLE_CLIENT_ID') ?? '').trim();
    this.audiences = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  get enabled(): boolean {
    return this.audiences.length > 0;
  }

  async verify(idToken: string): Promise<VerifiedGoogleProfile> {
    if (!this.enabled) {
      throw new ServiceUnavailableException(
        'Google OAuth is not configured on backend (set GOOGLE_CLIENT_ID).',
      );
    }

    try {
      const ticket = await this.client.verifyIdToken({
        idToken,
        audience: this.audiences,
      });
      const payload = ticket.getPayload();
      if (!payload || !payload.sub || !payload.email) {
        throw new UnauthorizedException('Google token payload is incomplete.');
      }
      if (payload.iss !== 'accounts.google.com' && payload.iss !== 'https://accounts.google.com') {
        throw new UnauthorizedException('Invalid Google token issuer.');
      }
      if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
        throw new UnauthorizedException('Google ID token has expired.');
      }
      if (!payload.email_verified) {
        throw new UnauthorizedException('Google account email is not verified.');
      }
      return {
        sub: payload.sub,
        email: payload.email.toLowerCase(),
        emailVerified: payload.email_verified,
        name: payload.name,
        givenName: payload.given_name,
        familyName: payload.family_name,
        picture: payload.picture,
      };
    } catch (err) {
      if (err instanceof UnauthorizedException || err instanceof ServiceUnavailableException) {
        throw err;
      }
      throw new UnauthorizedException('Invalid or expired Google ID token.');
    }
  }
}
