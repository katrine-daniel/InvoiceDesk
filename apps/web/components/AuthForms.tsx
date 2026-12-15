'use client';

import Link from 'next/link';
import { useActionState, type InputHTMLAttributes, type ReactNode } from 'react';
import { loginAction, registerAction, type FormState } from '../app/actions';

const inputClass =
  'mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 aria-[invalid=true]:border-red-500';

function Field({
  name,
  label,
  state,
  hint,
  ...input
}: {
  name: string;
  label: string;
  state: FormState;
  hint?: string;
} & InputHTMLAttributes<HTMLInputElement>) {
  const error = state.errors?.[name];
  return (
    <div>
      <label htmlFor={name} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      <input
        id={name}
        name={name}
        defaultValue={state.values?.[name]}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${name}-error` : hint ? `${name}-hint` : undefined}
        className={inputClass}
        {...input}
      />
      {error ? (
        <p id={`${name}-error`} className="mt-1 text-xs text-red-700">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${name}-hint`} className="mt-1 text-xs text-slate-500">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

function FormShell({
  title,
  state,
  pending,
  submit,
  footer,
  children,
  action,
}: {
  title: string;
  state: FormState;
  pending: boolean;
  submit: string;
  footer: ReactNode;
  children: ReactNode;
  action: (form: FormData) => void;
}) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12">
      <p className="text-sm font-semibold tracking-wide text-indigo-600">INVOICEDESK</p>
      <h1 className="mb-6 text-2xl font-bold">{title}</h1>
      <form action={action} noValidate className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        {state.message && (
          <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {state.message}
          </p>
        )}
        {children}
        <button
          type="submit"
          disabled={pending}
          className="w-full rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {pending ? 'Please wait…' : submit}
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-slate-600">{footer}</p>
    </main>
  );
}

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(loginAction, {});
  return (
    <FormShell
      title="Sign in"
      state={state}
      pending={pending}
      submit="Sign in"
      action={action}
      footer={
        <>
          New to InvoiceDesk?{' '}
          <Link href="/register" className="font-medium text-indigo-600 hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <input type="hidden" name="next" value={next} />
      <Field name="email" label="Email" type="email" autoComplete="email" required state={state} />
      <Field name="password" label="Password" type="password" autoComplete="current-password" required state={state} />
    </FormShell>
  );
}

export function RegisterForm() {
  const [state, action, pending] = useActionState(registerAction, {});
  return (
    <FormShell
      title="Create your account"
      state={state}
      pending={pending}
      submit="Create account"
      action={action}
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-indigo-600 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <Field name="businessName" label="Business name" autoComplete="organization" required state={state} />
      <div className="grid grid-cols-3 gap-3">
        <Field
          name="stateCode"
          label="State code"
          inputMode="numeric"
          maxLength={2}
          required
          state={state}
          hint="e.g. 27"
        />
        <div className="col-span-2">
          <Field name="gstin" label="GSTIN (optional)" maxLength={15} state={state} />
        </div>
      </div>
      <Field name="name" label="Your name" autoComplete="name" required state={state} />
      <Field name="email" label="Email" type="email" autoComplete="email" required state={state} />
      <Field
        name="password"
        label="Password"
        type="password"
        autoComplete="new-password"
        required
        state={state}
        hint="At least 8 characters, with a letter and a digit."
      />
    </FormShell>
  );
}
