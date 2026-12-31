import type { Settings } from './store'

/**
 * The panel look, in the one shape the native half reads.
 *
 * It lives here, apart from the settings page, because the native half needs it the moment the
 * plugin starts: before this, only the settings page ever sent it, so after a restart the panel
 * fell back to its shipped colours and a background picture was never drawn until the settings
 * page had been opened once.
 */

/** A colour from the settings as #aarrggbb, which is what the native half reads. */
export function hex8(colour: string, alpha: string): string {
	const clean = (colour || '#000000').replace('#', '')
	const six = clean.length >= 6 ? clean.slice(-6) : clean.padEnd(6, '0')
	return `#${alpha}${six}`
}

export function panelStyle(values: Settings): Record<string, unknown> {
	return {
		theme: values.theme,
		bg: hex8(values.panelBg, values.glass ? '8c' : 'ff'),
		border: hex8(values.panelBorder, '8c'),
		text: hex8(values.panelText, 'ff'),
		name: hex8(values.panelName, 'ff'),
		nameMine: hex8(values.panelNameMine, 'ff'),
		nameOther: hex8(values.panelNameOther, 'ff'),
		mine: hex8(values.panelMine, 'ff'),
		other: hex8(values.panelOther, 'ff'),
		radiusDp: values.panelRadius,
		widthDp: values.panelWidth,
		heightDp: values.panelHeight,
		msgSp: values.msgSize,
		nameSp: values.nameSize,
		titleSp: values.nameSize + 4,
		gapDp: values.gap,
		sendColor: hex8(values.sendColor, 'ff'),
		sendText: hex8(values.sendText, 'ff'),
		fieldColor: hex8(values.fieldColor, 'ff'),
		fieldText: hex8(values.fieldText, 'ff'),
		showHeader: values.showHeader,
		showAvatar: values.showAvatar,
		showClose: values.showClose,
		showHide: values.showHide,
		avatarBeside: values.avatarBeside,
		imageUrl: values.bgImage,
		blur: values.bgBlur,
		dim: values.bgDim,
		glass: values.glass,
		sendReal: values.sendReal === true,
	}
}

/** Everything the native half needs about the bubble, apart from the look. */
export function bubbleOptions(values: Settings): Record<string, unknown> {
	return {
		sizeDp: values.sizeDp,
		badge: values.badge,
		opacity: values.opacity,
		onlyUnread: values.onlyUnread,
		hideUntilMessage: values.hideUntilMessage,
		autoHideInDiscord: values.autoHideInDiscord,
		ringOn: values.ringOn,
		ringColor: values.ringColor,
		ringAlpha: values.ringOpacity,
		rememberPanel: values.rememberPanel,
		// The picker's two tile sizes, in dp: each its own, so one slider never moves the other.
		stickerSize: values.stickerSize,
		emojiSize: values.emojiSize,
		style: panelStyle(values),
	}
}
