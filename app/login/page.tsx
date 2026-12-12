import { redirect } from 'next/navigation'
import { getCurrentUser, hasAnyUser } from '@/lib/auth'
import LoginForm from './LoginForm'

export const dynamic = 'force-dynamic'

// The login screen. Before anyone has an account it shows FIRST-TIME SETUP
// (old passcode → create the Owner). After that: email + password.
export default async function Login() {
  if (await getCurrentUser()) redirect('/')
  let setup = false
  let problem = ''
  try {
    setup = !(await hasAnyUser())
  } catch (e: any) {
    problem = e?.message ?? 'Could not reach the database.'
  }
  return <LoginForm setup={setup} problem={problem} />
}
