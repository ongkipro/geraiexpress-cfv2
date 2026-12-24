/** The seller's Mengantar dashboard for the environment of this gerai's connection. */
export const sellerWebUrl = (environment: string | null | undefined) => (environment === "sandbox" ? "https://sandbox.mengantar.com" : "https://app.mengantar.com")
