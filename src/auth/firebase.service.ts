import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { App, cert, getApps, initializeApp } from 'firebase-admin/app';
import { Auth, getAuth } from 'firebase-admin/auth';

export interface VerifiedFirebaseProfile {
  uid: string;
  phone?: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

export abstract class FirebaseTokenVerifier {
  abstract verifyIdToken(idToken: string): Promise<VerifiedFirebaseProfile>;
}

@Injectable()
export class FirebaseService extends FirebaseTokenVerifier {
  private readonly logger = new Logger(FirebaseService.name);
  private readonly app: App | null = null;
  private readonly checkRevoked: boolean = false;
  private readonly adminCredentialReady: boolean = false;

  constructor(config: ConfigService) {
    super();
    const saB64 = (config.get<string>('FIREBASE_SERVICE_ACCOUNT_BASE64') ?? '').trim();
    const saRawJson = (config.get<string>('FIREBASE_SERVICE_ACCOUNT_JSON') ?? '').trim();

    let projectId = (config.get<string>('FIREBASE_PROJECT_ID') ?? '').trim();
    let clientEmail = (config.get<string>('FIREBASE_CLIENT_EMAIL') ?? '').trim();
    let privateKey = (config.get<string>('FIREBASE_PRIVATE_KEY') ?? '')
      .replace(/\\n/g, '\n')
      .trim();

    const jsonCandidate = saB64
      ? Buffer.from(saB64, 'base64').toString('utf8')
      : saRawJson;

    if (jsonCandidate) {
      try {
        const parsed = JSON.parse(jsonCandidate) as {
          project_id?: string;
          client_email?: string;
          private_key?: string;
        };
        if (parsed.project_id) projectId = parsed.project_id.trim();
        if (parsed.client_email) clientEmail = parsed.client_email.trim();
        if (parsed.private_key) privateKey = parsed.private_key.replace(/\\n/g, '\n').trim();
      } catch {
        this.logger.error('Failed to parse Firebase service account configuration JSON');
      }
    }

    if (projectId) {
      const existing = getApps().find((a) => a.name === 'dukan-firebase-auth');
      if (existing) {
        this.app = existing;
        this.adminCredentialReady = Boolean(clientEmail && privateKey);
        this.checkRevoked = this.adminCredentialReady;
      } else if (clientEmail && privateKey) {
        this.app = initializeApp(
          { credential: cert({ projectId, clientEmail, privateKey }), projectId },
          'dukan-firebase-auth',
        );
        this.checkRevoked = true;
        this.adminCredentialReady = true;
      } else {
        this.app = initializeApp({ projectId }, 'dukan-firebase-auth');
      }
    }
  }

  get enabled(): boolean {
    return this.app !== null;
  }

  get hasAdminCredential(): boolean {
    return this.app !== null && this.adminCredentialReady;
  }

  getApp(): App | null {
    return this.app;
  }

  async verifyIdToken(idToken: string): Promise<VerifiedFirebaseProfile> {
    if (!this.app) {
      throw new ServiceUnavailableException(
        'Firebase Auth is not configured on backend (set FIREBASE_PROJECT_ID).',
      );
    }
    try {
      const auth: Auth = getAuth(this.app);
      const decoded = await auth.verifyIdToken(idToken, this.checkRevoked);
      if (!decoded.uid) {
        throw new UnauthorizedException('Firebase token missing uid.');
      }
      const email = decoded.email?.toLowerCase();
      const emailVerified = decoded.email_verified === true;
      if (email && !emailVerified && !decoded.phone_number) {
        throw new UnauthorizedException('Firebase account email is not verified.');
      }
      return {
        uid: decoded.uid,
        phone: decoded.phone_number,
        email,
        emailVerified,
        name: typeof decoded.name === 'string' ? decoded.name : undefined,
        picture: typeof decoded.picture === 'string' ? decoded.picture : undefined,
      };
    } catch (err) {
      if (err instanceof UnauthorizedException || err instanceof ServiceUnavailableException) {
        throw err;
      }
      throw new UnauthorizedException('Invalid or expired Firebase ID token.');
    }
  }
}
