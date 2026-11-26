// SPDX-License-Identifier: GPL-3.0-or-later
declare const validate: {
  (input: unknown): boolean
  errors?: {instancePath:string;message?:string}[] | null
}
export default validate

