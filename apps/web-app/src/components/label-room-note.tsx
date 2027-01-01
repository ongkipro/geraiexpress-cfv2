import type { Room } from "../lib/label-room"
import { FieldDescription, FieldError } from "./ui/field"

/** Under a field that is printed on the label: the counter, or how many letters are too many. */
export function LabelRoomNote({ id, room }: { id: string; room: Room }) {
  if (room.error) return <FieldError id={id}>{room.error}</FieldError>
  return room.count ? <FieldDescription id={id} className="tabular-nums">{room.count}</FieldDescription> : null
}
