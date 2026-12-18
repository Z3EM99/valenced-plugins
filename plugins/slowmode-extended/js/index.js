/*!
 * Slowmode Extended for Valenced.
 * Forked from marklong.slowmode-extended 1.0.1 by MarkLong0467 (https://github.com/MarkLong0467/EskimoPlugins), taken 18 Dec 2026.
 * Upstream credits kept from its manifest:
 *   - sapphire (https://github.com/aeongdesu/vdplugins "Original SlowmodeExtended for Vendetta")
 * Changes in this fork: plugin id com.z3em99.slowmode-extended, author Z3EM_EGY, text-* text styles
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
(function(e,t){Object.defineProperty(e,Symbol.toStringTag,{value:`Module`});var n=21600,r=`SLOWMODE_VALUES`;function i(e,t){Object.defineProperty(e,r,{value:t,configurable:!0,enumerable:!0,writable:!0})}function a(e,t){var n=e[r];try{e[r]=t}catch{}if(e.SLOWMODE_VALUES!==t&&i(e,t),e.SLOWMODE_VALUES!==t)throw Error(`Discord would not let the list be replaced`);return function(){try{e[r]=n}catch{try{i(e,n)}catch{}}}}var o={found:`not found yet`,applied:!1,count:0,error:``};function s(){for(var e=[],t=0;t<=60;t++)e.push(t);for(var r=120;r<=3600;r+=60)e.push(r);for(var i=7200;i<=n;i+=3600)e.push(i);return e}function c(e){return e<60?`${e}s`:e<3600?`${e/60}m`:`${e/3600}h`}function l(){var e=s();return/*#__PURE__*/ (0,t.jsx)(valenced.react.ReactNative.ScrollView,{style:{flex:1},contentContainerStyle:{paddingBottom:38},children:/*#__PURE__*/ (0,t.jsxs)(valenced.discord.design.Design.Stack,{style:{paddingVertical:24,paddingHorizontal:12},spacing:24,children:[/*#__PURE__*/ (0,t.jsxs)(valenced.discord.design.Design.TableRowGroup,{title:`Status`,children:[/*#__PURE__*/ (0,t.jsx)(valenced.discord.design.Design.TableRow,{label:`Slowmode list`,subLabel:o.found},`found`),/*#__PURE__*/ (0,t.jsx)(valenced.discord.design.Design.TableRow,{label:`Extended list`,subLabel:o.applied?`In use: ${o.count} choices, 0s to ${c(n)}`:`Not applied${o.error?` (${o.error})`:``}`},`applied`)]}),/*#__PURE__*/ (0,t.jsxs)(valenced.discord.design.Design.TableRowGroup,{title:`How to use it`,children:[/*#__PURE__*/ (0,t.jsx)(valenced.discord.design.Design.TableRow,{label:`Channel settings > Slowmode`,subLabel:`The slider now has every second up to 1 minute, every minute up to 1 hour, and every hour up to 6 hours. You need to be allowed to manage the channel.`},`use`),/*#__PURE__*/ (0,t.jsx)(valenced.discord.design.Design.TableRow,{label:`All choices`,subLabel:e.map(c).join(`, `)},`values`)]})]})})}function u(e){var t=e;return t&&t.SLOWMODE_VALUES!==void 0?t:t?.default&&t.default.SLOWMODE_VALUES!==void 0?t.default:null}return e.default=plugin({SettingsComponent:l,start({cleanup:e}){e(valenced.modules.finders.getModules(valenced.modules.finders.filters.withProps(r),function(t){var n=u(t);if(!n)o.found=`a module matched, but it has no list`;else{var i=n[r];o.found=`found (${Array.isArray(i)?`${i.length} choices`:`in Discord`})`;try{var c=s();e(a(n,c)),o.applied=!0,o.count=c.length}catch(e){o.error=String(e?.message??e).slice(0,80)}}},{returnNamespace:!0}))}}),e})({},valenced.react.ReactJSXRuntime)
)

export default __module && __module.default ? __module.default : __module
