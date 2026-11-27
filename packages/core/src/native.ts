// SPDX-License-Identifier: AGPL-3.0-or-later
import validate from './native-validator.js'
import type { DefinitionPack } from './model'

export function parseDefinitionJson(text: string): DefinitionPack {
  const pack: unknown = JSON.parse(text)
  if (!validate(pack)) {
    const issue = validate.errors?.[0]
    throw Error(
      'Invalid native definition at ' +
        (issue?.instancePath || '/') +
        ' · ' +
        (issue?.message || 'schema mismatch'),
    )
  }
  return pack as DefinitionPack
}
