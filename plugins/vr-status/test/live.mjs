// Real requests to Discord, with a deliberately useless code and token: it
// proves the request shapes are accepted and shows what the failures look like.
import * as api from './api.cjs'

const url = api.authorizeUrl('STATE123', 'CHALLENGE123')
console.log('authorize:', url)

try {
	await api.exchangeCode('this-is-not-a-code', 'verifier-abc')
	console.log('token: unexpected success')
} catch (error) {
	console.log('token error:', error.status, error.code, '|', error.message)
}

try {
	await api.createSession('not-a-token', '')
	console.log('session: unexpected success')
} catch (error) {
	console.log('session error:', error.status, error.code, '|', error.message)
}

try {
	await api.deleteSession('not-a-token', 'nope')
	console.log('delete: unexpected success')
} catch (error) {
	console.log('delete error:', error.status, error.code, '|', error.message)
}

const page = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36' } })
const text = await page.text()
console.log('authorize page:', page.status, 'len', text.length)
for (const marker of ['invalid_client', 'invalid redirect_uri', 'unsupported_response_type', 'Authorize', 'oauth2']) {
	if (text.toLowerCase().includes(marker.toLowerCase())) console.log('  mentions:', marker)
}
