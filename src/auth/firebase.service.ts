import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { initializeApp, cert, App } from 'firebase-admin/app';
import { getAuth, Auth } from 'firebase-admin/auth';

@Injectable()
export class FirebaseService {
  private app: App | null = null;

  constructor(config: ConfigService) {
    const projectId = config.get<string>('FIREBASE_PROJECT_ID');
    const clientEmail = config.get<string>('FIREBASE_CLIENT_EMAIL');
    const privateKey = config.get<string>('FIREBASE_PRIVATE_KEY')?.replace(/\\n/g, '\n');

    if (projectId && clientEmail && privateKey) {
      this.app = initializeApp({
        credential: cert({ projectId, clientEmail, privateKey }),
      });
    }
  }

  get enabled(): boolean {
    return this.app !== null;
  }

  async verifyIdToken(idToken: string): Promise<{ uid: string; phone?: string; email?: string; name?: string }> {
    if (!this.app) {
      throw new Error('Firebase not configured (set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY)');
    }
    const auth: Auth = getAuth(this.app);
    const decoded = await auth.verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      phone: decoded.phone_number,
      email: decoded.email,
      name: decoded.name,
    };
  }
}
