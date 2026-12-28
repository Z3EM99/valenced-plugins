/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The ported screen asks for its strings through t() and tx(). This build has
 * one language, so they hand the string back, filling in {name} placeholders.
 */
const fill = (text: string, values?: Record<string, string>) => {
	if (!values) return text
	return text.replace(/\{(\w+)\}/g, (whole, key: string) =>
		Object.prototype.hasOwnProperty.call(values, key) ? values[key] : whole,
	)
}

export const t = (text: string, values?: Record<string, string>) => fill(text, values)
export const tx = (text: string, values?: Record<string, string>) => fill(text, values)
