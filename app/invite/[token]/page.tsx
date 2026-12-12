import { findLinkToken } from '@/lib/auth'
import SetPasswordForm from './SetPasswordForm'

export const dynamic = 'force-dynamic'

// The page behind an invite / reset link. Shows who the link is for and lets
// them choose a password. Expired, used, or disabled → a friendly dead end.
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const link = await findLinkToken(token)
  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="brand" style={{ marginBottom: 8 }}>
          <img className="logo" src="/icons/logo.svg" alt="" aria-hidden="true" /> KKH OS
        </div>
        {!link ? (
          <>
            <h1 className="ph" style={{ fontSize: 18 }}>This link doesn&apos;t work</h1>
            <p className="cap" style={{ margin: '4px 0 0' }}>
              It may have expired or already been used. Ask the owner to send you a new link.
            </p>
          </>
        ) : (
          <SetPasswordForm
            token={token}
            kind={link.kind}
            name={link.user.name}
            email={link.user.email}
          />
        )}
      </div>
    </div>
  )
}
