/*!
 * Valid User for Valenced.
 * Forked from marklong.valid-user 1.0.1 by MarkLong0467 (https://github.com/MarkLong0467/EskimoPlugins), taken 18 Dec 2026.
 * Changes in this fork: plugin id com.z3em99.valid-user, author Z3EM_EGY, text-* text styles
 * updated to body-* for Discord 358.15. The code below is otherwise the upstream code.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms
 * of the GNU General Public License as published by the Free Software Foundation, either
 * version 3 of the License, or (at your option) any later version.
 * This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY;
 * without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
 * See the GNU General Public License for more details. You should have received a copy of
 * the GNU General Public License along with this program. If not, see
 * <https://www.gnu.org/licenses/>.
 */

const __module = (
(function(e){Object.defineProperty(e,Symbol.toStringTag,{value:`Module`});var t=`[valid-user]`,n=/<@!?(\d{17,20})>/g,r=[`MESSAGE_CREATE`,`MESSAGE_UPDATE`],i=[`LOAD_MESSAGES_SUCCESS`,`LOAD_MESSAGES_AROUND_SUCCESS`,`LOAD_PINNED_MESSAGES_SUCCESS`,`LOAD_RECENT_MENTIONS_SUCCESS`],a=function(){return valenced.discord.flux.Stores.UserStore},o=function(){return valenced.discord.flux.Stores.MessageStore};function s(e){return!!a()?.getUser?.(e)}function c(e,t){return o()?.getMessage?.(e,t)}function l(e,t){valenced.discord.common.flux.Dispatcher.dispatch({type:`MESSAGE_UPDATE`,message:{id:e.id,channel_id:e.channel_id??t,content:e.content,embeds:e.embeds}})}var u=!1,d,f=[],p=/* @__PURE__ */ new Map,m=/* @__PURE__ */ new Set,h=!1;function g(){return u=!0,function(){u=!1,f.length=0,p.clear()}}function _(e){d=e,y()}function v(e,t,n){if(!(s(e)||m.has(e))){var r=p.get(e);if(!r){if(f.length>=200)return;r=/* @__PURE__ */ new Map,p.set(e,r),f.push(e)}r.set(t,n)}}function y(){if(!h&&u&&d){var e=f.shift();if(e){h=!0;var t;try{t=Promise.resolve(d.getUser(e))}catch(e){t=Promise.reject(e)}t.catch(function(){return m.add(e)}).then(function(){return b(e)}).finally(function(){h=!1,setTimeout(y,300)})}}}function b(e){var t=p.get(e);if(p.delete(e),u&&t&&s(e))for(var[n,r]of t){var i=c(r,n);i&&l(i,r)}}function*x(e){typeof e.content==`string`&&(yield e.content);for(var t of e.embeds??[]){for(var n of[t?.title,t?.description,t?.author?.name,t?.footer?.text,t?.rawTitle,t?.rawDescription])typeof n==`string`&&(yield n);for(var r of t?.fields??[])typeof r?.name==`string`&&(yield r.name),typeof r?.value==`string`&&(yield r.value),typeof r?.rawName==`string`&&(yield r.rawName),typeof r?.rawValue==`string`&&(yield r.rawValue)}}function S(e,t){if(e?.id){var r=e.channel_id??t;if(r){var i=[e];for(var a of e.message_snapshots??[])a?.message&&i.push(a.message);for(var o of i)for(var s of x(o))for(var c of s.matchAll(n))v(c[1],e.id,r);y()}}}return e.default=plugin({start({cleanup:e}){var n=function(n){e(valenced.discord.flux.onFluxEventDispatched(n,function(e){try{S(e.message)}catch(e){console.warn(`${t} ${n} scan failed:`,String(e))}return e}))},a=function(n){e(valenced.discord.flux.onFluxEventDispatched(n,function(e){try{if(Array.isArray(e.messages))for(var r of e.messages)S(r,e.channelId)}catch(e){console.warn(`${t} ${n} scan failed:`,String(e))}return e}))};e(g()),e(valenced.modules.finders.getModules(valenced.modules.finders.filters.withProps(`getUser`,`fetchCurrentUser`),_));for(var o of r)n(o);for(var s of i)a(s)}}),e})({})
)

export default __module && __module.default ? __module.default : __module
