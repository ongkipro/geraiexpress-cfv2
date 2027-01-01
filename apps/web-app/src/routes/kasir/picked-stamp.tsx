import { cn } from "cn"

/** The chosen courier (DEC-403): a rubber stamp in brand ink, pressed once. The row itself carries `aria-checked`. */
export const PickedStamp = ({ className }: { className?: string }) => (
  <svg aria-hidden data-picked viewBox="0 0 96 36" fill="none" className={cn("gx-stamp h-auto -rotate-4 text-primary", className)}>
    <path fill="currentColor" d="M20.4 2.7L49.5 2.55L77.2 2.85L89.2 2.7Q93.9 2.7 93.8 7.5L93.95 16.4L93.75 21.7L91.4 21.5L91.55 15.6L91.35 7.7Q91.35 5.15 88.8 5.2L66.8 5.08L41.2 5.25L20.3 4.95ZM91.4 23.6L93.85 23.75L93.75 28.6Q93.75 33.3 89.1 33.25L63.1 33.42L63.2 30.88L88.7 30.92Q91.4 30.9 91.35 28.2ZM60.9 30.92L61 33.3L33.4 33.15L6.8 33.3Q2.15 33.25 2.25 28.5L2.08 16.1L2.25 7.4Q2.15 2.65 6.9 2.75L18.1 2.65L18.2 5.02L7.25 5.15Q4.65 5.15 4.7 7.75L4.52 17.8L4.7 28.25Q4.7 30.88 7.3 30.88L39.6 31.05Z" />
    <path d="M9.1 18.2L12.4 21.7L18.2 14.2" stroke="currentColor" strokeWidth="2.45" strokeLinecap="round" strokeLinejoin="round" />
    <path fill="currentColor" fillRule="evenodd" d="M30.7 11.1H35C38 11.1 39.5 13.4 39.5 18C39.5 22.6 38 24.9 35 24.9H30.7ZM33.15 13.35V22.65H34.85C36.4 22.65 37.05 21.05 37.05 18C37.05 14.95 36.4 13.35 34.85 13.35ZM41.9 11.1H44.35V24.9H41.9ZM46.8 11.1H51.5C53.95 11.1 55.3 12.7 55.3 15.45C55.3 18.2 53.95 19.8 51.5 19.8H49.25V24.9H46.8ZM49.25 13.25V17.65H51.2C52.35 17.65 52.88 16.9 52.88 15.45C52.88 14 52.35 13.25 51.2 13.25ZM57.4 11.1H59.85V24.9H57.4ZM62.3 11.1H64.75V22.6H69.3V24.9H62.3ZM71.3 11.1H73.75V24.9H71.3ZM76.2 11.1H78.65V16.65H82.65V11.1H85.1V24.9H82.65V18.85H78.65V24.9H76.2Z" />
  </svg>
)
