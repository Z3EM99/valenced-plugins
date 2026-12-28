/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * This build has no channel to share a profile over: a profile stays on the
 * phone it was made on. The screen calls this after saving, and it does nothing.
 */
import type { CustomProfileData } from './data'

export async function shareMyProfile(_id: string, _data: CustomProfileData | null): Promise<void> {}
