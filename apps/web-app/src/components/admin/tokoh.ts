// The people of the gerai (DEC-342), one still per pose. The app host only serves `/assets/*` and root files, so the
// files of `public/tokoh/` are imported (hashed), as in courier-logo.tsx; the brand site serves them at `/tokoh/*`.
import iLabel from "../../../public/tokoh/i-label.svg?url&no-inline"
import iPoint from "../../../public/tokoh/i-point.svg?url&no-inline"
import kArrive from "../../../public/tokoh/k-arrive.svg?url&no-inline"
import pPoint from "../../../public/tokoh/p-point.svg?url&no-inline"
import pRefuse from "../../../public/tokoh/p-refuse.svg?url&no-inline"
import pRest from "../../../public/tokoh/p-rest.svg?url&no-inline"

export const TOKOH = { "i-label": iLabel, "i-point": iPoint, "k-arrive": kArrive, "p-point": pPoint, "p-refuse": pRefuse, "p-rest": pRest }
export type Who = keyof typeof TOKOH
