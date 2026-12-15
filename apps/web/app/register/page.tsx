import type { Metadata } from 'next';
import { RegisterForm } from '../../components/AuthForms';

export const metadata: Metadata = { title: 'Create an account · InvoiceDesk' };

export default function RegisterPage() {
  return <RegisterForm />;
}
