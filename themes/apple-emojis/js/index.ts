/// <reference types="@valenced/themes-api" />

export default plugin({
    preInit({ themes }) {
        themes.registerGroup('apple-emojis', {
            name: 'Apple Emojis',
            description: 'Apple emoji by Z3EM_EGY',
        })

        themes.registerEmojiPack('apple-emojis', 'apple', {
            name: 'Apple Emojis',
            description: 'Apple emoji font set.',
            font: 'assets/emoji/Apple Emojis.ttf',
        })
    },
})
