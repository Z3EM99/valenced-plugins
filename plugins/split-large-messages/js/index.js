/*!
 * Split Large Messages for Valenced.
 * Forked from marklong.split-large-messages 1.0.2 by MarkLong0467 (https://github.com/MarkLong0467/EskimoPlugins), taken 18 Dec 2026.
 * Changes in this fork: plugin id com.z3em99.split-large-messages, author Z3EM_EGY, text-* text styles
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
(function(e){Object.defineProperty(e,Symbol.toStringTag,{value:`Module`});var t=2e3,n=4e3,r=[1,2];function i(){var e=valenced.discord.flux.Stores.UserStore?.getCurrentUser?.()?.premiumType;return e!==void 0&&r.includes(e)?n:t}function a(e,t){for(var n=[],r=e;r.length>t;){var i=r.lastIndexOf(`
`,t);i<t/2&&(i=r.lastIndexOf(` `,t)),i<t/2&&(i=t),n.push(r.slice(0,i).trimEnd()),r=r.slice(i).replace(/^[ \n]/,``)}return r.length&&n.push(r),n.filter(function(e){return e.length>0})}function o(e){e(valenced.modules.finders.getModules(valenced.modules.finders.filters.withProps(`sendMessage`,`receiveMessage`),function(t){e(valenced.patcher.instead(t,`sendMessage`,function(e,t){var n=this,[r,o,s,c]=e,l=i();if(typeof o?.content!=`string`||o.content.length<=l)return Reflect.apply(t,this,e);var u=a(o.content,l),{attachmentsToUpload:d,onAttachmentUploadError:f,...p}=c??{},m=d?{attachmentsToUpload:d,onAttachmentUploadError:f}:{},h=Promise.resolve(Reflect.apply(t,this,[r,{...o,content:u[0]},s,{...p,attachmentsToUpload:[]}]));return u.slice(1).forEach(function(e,i,a){h=h.then(function(){var{nonce:c,...l}=o;return Reflect.apply(t,n,[r,{...l,content:e},s,i===a.length-1?m:{}])})}),h}))}))}return e.default=plugin({start({cleanup:e}){o(e)}}),e})({})
)

export default __module && __module.default ? __module.default : __module
