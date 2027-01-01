import { redirect } from "@tanstack/react-router"
import { api } from "./api"
import { safeReturnPath } from "./return-path"

/**
 * `beforeLoad` of `/masuk` and `/masuk/kode`: a signed-in operator goes where a sign-in goes (the page that asked for it, else home; an account without
 * an active gerai is sent on to `/daftar/status` from there). It only reads `/auth/me`: a 401 or a failed read leaves
 * the page as it is, and reading ahead (`preload`, as on `/daftar`) asks nothing. The demo visitor stays: this is the
 * page where they sign in to a gerai of their own.
 */
export async function signedInGoesHome({ preload, location }: { preload: boolean; location?: { state: { kembali?: string } } }): Promise<void> {
  if (preload) return
  // lazy: a read that has not answered in 3 s counts as failed, so a slow line never keeps the sign-in form away.
  const me = await Promise.race([api<{ demo?: boolean }>("/auth/me").catch(() => null), new Promise<null>((done) => setTimeout(done, 3000, null))])
  if (me && !me.demo) {
    const back = location?.state.kembali && safeReturnPath(location.state.kembali, window.location.origin)
    if (back) throw redirect({ href: back, replace: true })
    throw redirect({ to: "/", replace: true })
  }
}
