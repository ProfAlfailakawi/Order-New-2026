import { GoogleAuthProvider, signInWithCredential, type Auth } from 'firebase/auth';

/** The Windows app signs in with Google through the system browser; browsers and phones return null. */
export function windowsGoogleSignIn(auth: Auth) {
  const signIn = (window as { __windowsGoogleSignIn?: () => Promise<string> }).__windowsGoogleSignIn;
  return signIn ? signIn().then((idToken) => signInWithCredential(auth, GoogleAuthProvider.credential(idToken))) : null;
}
