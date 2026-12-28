import { LoginForm } from "@/features/auth/components/login-form";
import { SignedInRedirect } from "@/features/auth/components/signed-in-redirect";

/** A static file. The "already signed in?" check runs in the browser. */
export default function LoginPage() {
  return (
    <>
      <SignedInRedirect />
      <LoginForm />
    </>
  );
}
