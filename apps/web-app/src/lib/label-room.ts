import { LABEL_ADDRESS_MAX, LABEL_NAME_MAX, labelAddress, labelName, labelTooLong } from "@gx/domain/contacts"

/** Room to paste a long text: it is shown whole and shortened by the operator, never cut by the field. */
export const LABEL_INPUT_MAX = 500

/** What a field says about the label: nothing, a counter from 75 % on, or how many letters to remove. */
export interface Room { count?: string; error?: string }
const room = ({ length, over }: { length: number; over: number }, max: number, prefix = ""): Room =>
  over ? { error: labelTooLong(over) } : length >= max * 0.75 ? { count: `${prefix}${length}/${max}` } : {}

export const nameRoom = (name: string) => room(labelName(name), LABEL_NAME_MAX)
export const addressRoom = (street: string, note = "") => room(labelAddress(street, note), LABEL_ADDRESS_MAX, note.trim() ? "Alamat + patokan " : "")

/** A saved recipient that does not fit the label: what to shorten before a parcel is made for it. */
export function recipientTooLong(c: { name?: string; street_address?: string; address_note?: string | null }): string[] {
  const name = labelName(c.name).over
  const address = labelAddress(c.street_address, c.address_note).over
  return [...(name ? [labelTooLong(name, "Nama")] : []), ...(address ? [labelTooLong(address, "Alamat")] : [])]
}
