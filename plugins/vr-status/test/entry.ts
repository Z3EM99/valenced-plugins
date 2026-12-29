// Test entry: one bundled copy of the store and the session, so a test can
// bind a fake storage and drive the same code the app drives.
export { bind, settings, update } from '../js/store'
export * as session from '../js/session'
export { logText } from '../js/log'
