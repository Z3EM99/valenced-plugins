/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Native modules the ported screen asks for. This build exposes none through a
 * plugin, so every lookup answers undefined and the screen falls back to its
 * own paths: a picture is a link, not a gallery pick.
 */
export function getNativeModule(_name: string): undefined {
	return undefined
}
