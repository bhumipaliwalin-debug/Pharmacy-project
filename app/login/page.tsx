import { CashierLoginForm } from './login-form'
import { listCashiers } from '@/lib/session'

export default async function LoginPage() {
  const cashiers = await listCashiers()
  return <CashierLoginForm cashiers={cashiers} />
}
