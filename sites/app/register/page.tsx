import { AuthForm } from '@/components/auth-form';

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  return <AuthForm mode="register" callbackUrl={(await searchParams).callbackUrl} />;
}
