import type { Request, Response, NextFunction } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import fs from 'fs';
import path from 'path';

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
let projectId = process.env.FIREBASE_PROJECT_ID || '';

try {
  if (!projectId && fs.existsSync(configPath)) {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    if (typeof raw?.projectId === 'string') {
      projectId = raw.projectId;
    }
  }
} catch {
  // Handled gracefully during token check
}

const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

export interface AuthenticatedUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in to process images.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing Firebase ID token.' });
    return;
  }

  if (!projectId) {
    res.status(503).json({ error: 'Firebase project configuration missing on server.' });
    return;
  }

  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    });

    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    if (!uid) {
      res.status(401).json({ error: 'Invalid authentication token subject.' });
      return;
    }

    // The UI and Firestore rules already require a verified email; enforce
    // it on the API too so unverified throwaway accounts cannot consume
    // processing or claim a plan by registering someone else's email.
    if (payload.email_verified !== true) {
      res.status(403).json({
        error: 'Please verify your email address before processing images.',
        code: 'EMAIL_NOT_VERIFIED',
      });
      return;
    }

    req.user = {
      uid,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      emailVerified: true,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token. Please sign in again.' });
  }
}
