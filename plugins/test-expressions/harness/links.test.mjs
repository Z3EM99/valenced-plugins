import { parseLink, realifyMessage, linkFor, markupFor, stickerUrlFor } from '../js/links.ts'

const deps = {
	emojis: true,
	stickers: true,
	emojiUrl: ({ id, animated, size }) => `emoji:${id}:${animated}:${size}`,
	stickerUrl: (s) => `sticker:${s.id}:${s.format_type}`,
	stickerById: () => undefined,
}
const check = (ok, what) => { if (!ok) throw new Error(`failed: ${what}`) }

check(parseLink('https://cdn.discordapp.com/emojis/1.webp?size=48&name=a%20b')?.name === 'a b', 'name decode')
check(parseLink('https://media.discordapp.net/stickers/2.gif?size=160')?.animated === true, 'gif animated')
check(parseLink('https://example.com/emojis/1.webp') === null, 'foreign host ignored')
check(parseLink(undefined) === null, 'no url')

// a message that is nothing but emojis is jumbo
const only = realifyMessage({ content: [
	{ type: 'link', target: 'https://cdn.discordapp.com/emojis/9.webp?name=x' },
	{ type: 'link', target: 'https://cdn.discordapp.com/emojis/10.webp?name=y' },
] }, deps)
check(only.content.every((n) => n.jumboable === true), 'jumbo')

// an image embed carrying a sticker becomes the sticker and the embed goes
const embedded = realifyMessage({ content: [], embeds: [{ type: 'image', url: 'https://media.discordapp.net/stickers/7.png?size=160&name=s' }] }, deps)
check(embedded.stickers?.[0]?.id === '7', 'sticker from embed')
check(embedded.embeds.length === 0, 'embed dropped')
check(embedded.useAttachmentGridLayout === false, 'grid layout off')

// a Lottie sticker is left as the link it is
const lottie = realifyMessage({ content: [{ type: 'link', target: 'https://media.discordapp.net/stickers/8.json' }] }, deps)
check(lottie === null, 'lottie left alone')

// nothing to do, nothing comes back
check(realifyMessage({ content: [{ type: 'text', content: 'hi' }] }, deps) === null, 'plain text untouched')
check(realifyMessage({ content: 'a string body' }, deps) === null, 'string body untouched')

// switches off
check(realifyMessage({ content: [{ type: 'link', target: 'https://cdn.discordapp.com/emojis/1.webp' }] }, { ...deps, emojis: false }) === null, 'emojis off')

// what a sent expression looks like
check(linkFor('u', 'n', 'name') === '[n](u)', 'name link')
check(linkFor('u', 'n', 'plain') === 'u', 'plain link')
check(linkFor('u', 'n', 'invisible').startsWith('[\u2800]('), 'invisible link')
check(markupFor({ id: '5', name: 'pepe~2', animated: true }) === '<a:pepe:5>', 'markup')
check(stickerUrlFor('5', 'a b', 4, 160).includes('/stickers/5.gif?size=160&name=a%20b'), 'sticker url')

console.log('links: all checks passed')
