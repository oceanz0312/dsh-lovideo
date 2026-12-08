// 插件自己的小控件。按 DSH 的要求只用宿主主题变量（--dsw-alias-*），不引用宿主的组件包；
// 类名一律 lv- 前缀，样式作为组件里的 <style> 渲染，卸载时一起移除。
import * as React from 'react'
import { fmtSec } from './api.js'
import { t, useT } from './i18n.js'

export const CSS = `
.lv-switch{position:relative;flex:none;width:36px;height:20px;border-radius:999px;corner-shape:round;border:0;padding:0;cursor:pointer;background:var(--dsw-alias-border-l3);transition:background-color var(--lv-dur) var(--lv-ease)}
.lv-switch i{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-switch-thumb);transition:transform var(--lv-dur) var(--lv-ease)}
.lv-switch.on{background:var(--dsw-alias-brand-primary)}
.lv-switch.on i{background:var(--dsw-alias-label-primary-foreground)}
.lv-switch.on i{transform:translateX(16px)}
.lv-switch:disabled{cursor:default;opacity:.5}
.lv-switch.busy i{animation:lv-pulse 0.9s var(--lv-ease) infinite alternate}
@keyframes lv-pulse{from{opacity:1}to{opacity:.35}}
.lv-opts{display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l2);border-radius:10px}
.lv-opt{display:flex;align-items:center;gap:12px;padding:9px 12px;border-top:1px solid var(--dsw-alias-border-l2)}
.lv-opt:first-child{border-top:0}
.lv-opt>.k{flex:none;width:34px;color:var(--dsw-alias-label-secondary);font-size:12.5px}
.lv-opt>.v{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.lv-opt>.v b{font-weight:500;font-size:13px}
.lv-opt.off>.v{opacity:.6}
.lv-dur{flex:none;display:flex;align-items:center;gap:10px;width:min(280px,45%)}
.lv-dur input{flex:1;min-width:0;height:18px;margin:0;appearance:none;-webkit-appearance:none;background:transparent;cursor:pointer}
.lv-dur input:disabled{cursor:default;opacity:.5}
.lv-dur input::-webkit-slider-runnable-track{height:4px;border-radius:999px;corner-shape:round;background:linear-gradient(to right,var(--dsw-alias-label-primary) var(--p),var(--dsw-alias-border-l4) var(--p))}
.lv-dur input::-webkit-slider-thumb{-webkit-appearance:none;width:16px;height:16px;margin-top:-6px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l4);box-shadow:0 1px 3px rgba(0,0,0,.2);transition:transform var(--lv-fast) var(--lv-ease)}
.lv-dur input:active::-webkit-slider-thumb{transform:scale(1.15)}
.lv-dur input:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 30%,transparent)}
.lv-dur-v{width:64px;text-align:right;font-variant-numeric:tabular-nums;font-size:12.5px;font-weight:500}
.lv-tile:disabled{cursor:default}
.lv-prows{display:flex;flex-direction:column;gap:8px}
.lv-prow{position:relative;display:flex;align-items:center;gap:10px;min-height:42px;padding:6px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px}
.lv-prow>.k{flex:none;width:30px;font-size:12px;color:var(--dsw-alias-label-secondary)}
html:not([lang^="zh"]) .lv-prow>.k{width:60px}
.lv-prow>.m{flex:1;min-width:0;display:flex;align-items:center;gap:8px;white-space:nowrap;overflow:hidden}
.lv-prow>.m b{font-weight:500;min-width:0;overflow:hidden;text-overflow:ellipsis;flex:0 1 auto}
.lv-prow>.m .lv-why{flex:1 1 0;min-width:40px}
.lv-prow.off>.m{opacity:.55}
.lv-prow .lv-dur{width:min(240px,40%)}
.lv-mini{flex:none;display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.lv-prow .lv-select.lv-src{flex:none;width:auto;max-width:200px;height:26px;font-size:12px;padding:0 24px 0 8px;background-position:right 7px center;background-size:10px 10px}
.lv-pnote{font-size:12px;padding:0 4px}
.lv-pnote a,.lv-vfoot a{color:var(--dsw-alias-state-business-primary);text-decoration:none}
.lv-card:has(.lv-vmenu){overflow:visible}
.lv-vwrap{position:relative;flex:none}
.lv-vmenu{position:absolute;right:0;top:calc(100% + 4px);z-index:30;width:330px;max-height:380px;overflow:auto;padding:6px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));box-shadow:0 12px 30px -10px rgba(0,0,0,.3);animation:lv-in var(--lv-dur) var(--lv-ease-out)}
.lv-vmenu h5{margin:4px 8px 6px;font-size:11.5px;font-weight:500;color:var(--dsw-alias-label-tertiary)}
.lv-vopt{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:7px;cursor:pointer;white-space:nowrap}
.lv-vopt:hover,.lv-vopt:focus-visible,.lv-vopt.on{background:var(--dsw-alias-interactive-bg-hover);outline:0}
.lv-vopt b{font-weight:500}
.lv-vopt .chk{margin-left:auto;font-size:12px}
.lv-vopt.na{cursor:default}
.lv-vopt.na:hover{background:transparent}
.lv-vopt.na b{color:var(--dsw-alias-label-tertiary)}
.lv-vtag{margin-left:auto;font-size:11.5px;color:var(--dsw-alias-label-tertiary)}
.lv-vgap{flex:none;width:26px}
.lv-vfoot{display:flex;justify-content:space-between;gap:8px;margin-top:4px;padding:8px 8px 2px;border-top:1px solid var(--dsw-alias-border-l2);font-size:12px}
.lv-listen{position:relative;overflow:hidden;min-width:64px;justify-content:center}
.lv-line>.lv-btn{height:32px}
.lv-listen svg{width:10px;height:10px;flex:none}
.lv-wave{display:inline-flex;align-items:center;gap:2px;height:12px;flex:none}
.lv-wave i{display:block;width:2px;height:3px;border-radius:1px;background:currentColor;transition:height 80ms linear}
@media (prefers-reduced-motion:reduce){.lv-wave i{transition:none}}
/* 试听按钮：分镜卡、设置页共用 */
.lv-listen.round{width:26px;min-width:26px;height:26px;padding:0;border-radius:50%;corner-shape:round;border:1px solid var(--dsw-alias-border-l4)}
.lv-listen.round .lv-wave{gap:1.5px}
.lv-style-why{font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary);margin-top:4px;text-align:left}
.lv-switches{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.lv-warn-text{color:var(--dsw-alias-state-warn-primary,#b26a00)}
.lv-switches label{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--dsw-alias-label-secondary)}
.lv,.lv-page,.lv-modal{--lv-ease:var(--ds-ease-in-out,cubic-bezier(.4,0,.2,1));--lv-ease-out:cubic-bezier(.16,1,.3,1);--lv-fast:var(--ds-transition-duration-fast,.1s);--lv-dur:var(--ds-transition-duration,.2s);--lv-slow:var(--ds-transition-duration-slow,.3s)}
.lv{font-family:var(--dsw-font-family,system-ui);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}
.lv *{box-sizing:border-box}
.lv-card{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));border-radius:var(--dsw-radius-md,12px);overflow:hidden}
.lv-card-head{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid var(--dsw-alias-border-l2);min-height:42px}
.lv-card-title{font-weight:600;font-size:13.5px}
.lv-card-body{padding:12px 14px}
.lv-card-foot{display:flex;align-items:center;gap:8px;padding:10px 14px;border-top:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-card-fill)}
.lv-mark{display:block;flex:none;border-radius:22%}
.lv-muted{color:var(--dsw-alias-label-secondary)}
.lv-subtle{color:var(--dsw-alias-label-tertiary);font-size:12px}
.lv-mono{font-family:var(--ds-font-family-code,ui-monospace,monospace);font-variant-numeric:tabular-nums}
.lv-row{display:flex;align-items:center;gap:8px}
.lv-grow{flex:1;min-width:0}
.lv-col{display:flex;flex-direction:column;gap:8px}
.lv-truncate{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lv-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;padding:0 12px;border-radius:999px;corner-shape:round;border:1px solid var(--dsw-alias-border-l4);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;white-space:nowrap;transition:background-color var(--lv-dur) var(--lv-ease),border-color var(--lv-dur) var(--lv-ease),color var(--lv-dur) var(--lv-ease),opacity var(--lv-dur) var(--lv-ease),transform var(--lv-fast) var(--lv-ease)}
.lv-btn:active:not(:disabled){transform:scale(.96)}
.lv-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.lv-btn:disabled{opacity:.45;cursor:default}
a.lv-btn{text-decoration:none}
.lv-btn.pri{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-inverted)}
.lv-btn.pri:hover{background:var(--dsw-alias-button-primary-hover)}
.lv-btn.ghost{border-color:transparent}
.lv-btn.sm{height:24px;padding:0 9px;font-size:12px}
.lv-btn.lg{height:34px;padding:0 16px;font-size:13.5px}
.lv-badge{transition:background-color var(--lv-slow) var(--lv-ease),color var(--lv-slow) var(--lv-ease);display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 8px;border-radius:999px;corner-shape:round;font-size:11.5px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.lv-badge.ok{color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent)}
.lv-badge.warn{color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 14%,transparent)}
.lv-badge.err{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}
.lv-badge.info{color:var(--dsw-alias-state-business-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent)}
.lv-bar{height:4px;border-radius:99px;background:var(--dsw-alias-interactive-bg-hover);overflow:hidden}
.lv-bar>i{display:block;height:100%;background:var(--dsw-alias-state-business-primary);border-radius:99px;transition:width var(--lv-slow) var(--lv-ease-out)}
.lv-media{position:relative;aspect-ratio:16/9;border-radius:8px;overflow:hidden;background:var(--dsw-alias-interactive-bg-hover)}
.lv-media.p{aspect-ratio:9/16}
.lv-media.p34{aspect-ratio:3/4}
.lv-media img,.lv-media video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;transition:transform var(--lv-slow) var(--lv-ease-out)}
.lv-media .lv-chip{position:absolute;left:6px;top:6px;z-index:2;font-size:11px;color:#fff;background:rgba(0,0,0,.55);border-radius:5px;padding:0 6px;line-height:18px}
.lv-media .lv-chip.r{left:auto;right:6px}
.lv-media .lv-chip.bl{top:auto;bottom:6px}
.lv-tile{position:relative}
.lv-star{position:absolute;right:4px;top:4px;z-index:3;width:28px;height:28px;padding:0;border:0;border-radius:8px;background:transparent;color:#fff;display:grid;place-items:center;cursor:pointer;opacity:0;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.55));transition:opacity var(--lv-dur) var(--lv-ease),transform var(--lv-fast) var(--lv-ease)}
.lv-tile:hover .lv-star,.lv-tile:focus-within .lv-star,.lv-star.on{opacity:1}
.lv-star:hover{transform:scale(1.15)}
.lv-star:active{transform:scale(.92)}
.lv-star.on{color:#f5b400}
.lv-star:focus-visible{outline:2px solid #fff;outline-offset:-2px}
@media (hover:none){.lv-star{opacity:1}}
.lv-media .lv-hv{z-index:1;pointer-events:none;background:#000;opacity:0;transition:opacity var(--lv-dur) var(--lv-ease)}
.lv-media .lv-hv.on{opacity:1}
.lv-player{position:relative;border-radius:10px;overflow:hidden;background:#000}
.lv-player video{display:block;width:100%;max-height:420px;background:#000}
.lv-speed{position:absolute;top:8px;right:8px;height:24px;min-width:40px;padding:0 9px;border:0;border-radius:999px;corner-shape:round;background:rgba(0,0,0,.55);color:#fff;font:inherit;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;cursor:pointer;opacity:.75;transition:opacity var(--lv-dur) var(--lv-ease),background-color var(--lv-dur) var(--lv-ease),transform var(--lv-fast) var(--lv-ease)}
.lv-player:hover .lv-speed,.lv-speed:focus-visible{opacity:1}
.lv-speed:hover{background:rgba(0,0,0,.75)}
.lv-speed:active{transform:scale(.94)}
.lv-player.p video{max-height:520px}
.lv-cap{position:absolute;left:5%;right:5%;bottom:13%;text-align:center;pointer-events:none}
.lv-cap span{display:inline-block;color:#fff;font-weight:600;font-size:clamp(12px,2.2vw,20px);line-height:1.35;text-shadow:0 0 3px #000,0 1px 3px #000,0 0 1px #000;padding:0 4px}
.lv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--lv-min,200px),1fr));gap:16px 14px}
.lv-tile{cursor:pointer;border-radius:10px;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left}
.lv-tile:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:3px}
.lv-tile .lv-media{transition:box-shadow var(--lv-dur) var(--lv-ease),transform var(--lv-dur) var(--lv-ease-out)}
.lv-tile:hover .lv-media{box-shadow:0 0 0 2px var(--dsw-alias-border-l4),0 6px 16px -8px rgba(0,0,0,.25);transform:translateY(-2px)}
.lv-tile:hover .lv-media img{transform:scale(1.03)}
.lv-tile:active .lv-media{transform:translateY(0) scale(.99)}
.lv-tile.on .lv-media{box-shadow:0 0 0 2px var(--dsw-alias-state-business-primary)}
.lv-tile-title{font-weight:500;margin-top:7px;font-size:13px}
.lv-input,.lv-select{height:32px;width:100%;border-radius:8px;border:1px solid var(--dsw-alias-border-l4);background:var(--dsw-alias-bg-base);color:inherit;font:inherit;padding:0 10px}
.lv-input,.lv-select{transition:border-color var(--lv-dur) var(--lv-ease),box-shadow var(--lv-dur) var(--lv-ease)}
.lv-select{appearance:none;-webkit-appearance:none;padding-right:32px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M3 4.5l3 3 3-3' fill='none' stroke='%23888' stroke-width='1.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 10px center;background-size:12px 12px;text-overflow:ellipsis;white-space:nowrap;overflow:hidden;cursor:pointer}
.lv-input:hover:not(:disabled):not(:focus),.lv-select:hover:not(:disabled):not(:focus){border-color:var(--dsw-alias-label-tertiary)}
.lv-select:disabled{cursor:default;opacity:.6}
.lv-input:focus,.lv-select:focus{outline:0;box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 25%,transparent);border-color:var(--dsw-alias-state-business-primary)}
.lv-field{display:flex;flex-direction:column;gap:5px}
.lv-field>label{font-size:12px;color:var(--dsw-alias-label-secondary)}
.lv-seg{display:inline-flex;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;corner-shape:round;padding:2px;gap:2px}
.lv-seg button{transition:background-color var(--lv-dur) var(--lv-ease),color var(--lv-dur) var(--lv-ease);height:26px;padding:0 12px;border:0;border-radius:999px;corner-shape:round;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;cursor:pointer}
.lv-seg button.on{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font-weight:500}
.lv-scenes{display:flex;flex-direction:column}
.lv-scene{display:grid;grid-template-columns:22px 1fr auto;gap:4px 10px;padding:9px 14px;border-top:1px solid var(--dsw-alias-border-l2)}
.lv-scene:first-child{border-top:0}
.lv-scene .n{font-size:12px;color:var(--dsw-alias-label-tertiary);padding-top:1px}
.lv-scene .t{font-weight:500}
.lv-scene .d{grid-column:2/4;color:var(--dsw-alias-label-secondary);font-size:12.5px}
.lv-scene .v{grid-column:2/4;font-size:12.5px}
.lv-scene .v::before{content:'“'}.lv-scene .v::after{content:'”'}
.lv-segs{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}
.lv-seg-tile{all:unset;display:block;width:100%;cursor:pointer;border-radius:8px}
.lv-seg-tile:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.lv-seg-tile .lv-media{transition:box-shadow var(--lv-dur) var(--lv-ease),transform var(--lv-dur) var(--lv-ease-out)}
.lv-seg-tile:hover .lv-media{transform:translateY(-1px);box-shadow:0 0 0 2px var(--dsw-alias-border-l4)}
.lv-seg-tile.on .lv-media{box-shadow:0 0 0 2px var(--dsw-alias-state-business-primary)}
.lv-seg-tile .lv-play{position:absolute;inset:0;display:grid;place-items:center;opacity:0;background:rgba(0,0,0,.25);transition:opacity var(--lv-dur) var(--lv-ease)}
.lv-seg-tile:hover .lv-play,.lv-seg-tile.on .lv-play{opacity:1}
.lv-play i{width:30px;height:30px;border-radius:50%;corner-shape:round;background:rgba(255,255,255,.92);display:grid;place-items:center}
.lv-play i::before{content:'';margin-left:3px;border-left:10px solid #111;border-top:6px solid transparent;border-bottom:6px solid transparent}
.lv-preview{display:flex;flex-direction:column;gap:6px;animation:lv-in var(--lv-slow) var(--lv-ease-out)}
.lv-empty{padding:40px 16px;text-align:center;color:var(--dsw-alias-label-tertiary)}
.lv-spin{flex:none;width:11px;height:11px;border-radius:50%;corner-shape:round;border:1.5px solid color-mix(in srgb,currentColor 25%,transparent);border-top-color:currentColor;animation:lv-spin .8s linear infinite;display:inline-block}
@keyframes lv-spin{to{transform:rotate(360deg)}}
.lv-shimmer{animation:lv-pulse 1.4s ease-in-out infinite}
@keyframes lv-pulse{50%{opacity:.45}}
.lv-err{color:var(--dsw-alias-state-error-primary);font-size:12.5px;animation:lv-in var(--lv-dur) var(--lv-ease-out)}
.lv-enter{animation:lv-in var(--lv-slow) var(--lv-ease-out)}
@keyframes lv-in{from{opacity:0;transform:translateY(4px)}}
@keyframes lv-fade{from{opacity:0}}
@keyframes lv-pop{from{opacity:0;transform:translateY(6px) scale(.97)}}
.lv-modal{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:24px;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.24));backdrop-filter:var(--dsw-mask-blur);animation:lv-fade var(--lv-dur) var(--lv-ease)}
.lv-modal.out{opacity:0;transition:opacity var(--lv-dur) var(--lv-ease)}
.lv-dialog{width:min(380px,100%);border-radius:14px;padding:20px 20px 16px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));border:1px solid var(--dsw-alias-border-l2);box-shadow:var(--dsw-shadow-lv3);color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family,system-ui);font-size:13px;line-height:1.55;animation:lv-pop var(--lv-slow) var(--lv-ease-out)}
.lv-modal.out .lv-dialog{transform:translateY(4px) scale(.98);transition:transform var(--lv-dur) var(--lv-ease)}
.lv-dialog h3{margin:0 0 6px;font-size:15px;font-weight:600}
.lv-dialog p{margin:0;color:var(--dsw-alias-label-secondary)}
.lv-dialog .acts{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}
.lv-btn.danger{background:var(--dsw-alias-state-error-primary);border-color:transparent;color:var(--dsw-alias-label-on-color)}
.lv-btn.danger:hover{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 88%,#000)}
@media (prefers-reduced-motion:reduce){.lv *,.lv-page *,.lv-modal,.lv-modal *{animation:none!important;transition:none!important}}
.lv-code{font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:22px;letter-spacing:.25em;padding:10px 14px;border-radius:10px;border:1px solid var(--dsw-alias-border-l4);text-align:center}
.lv-doctor{display:flex;flex-direction:column}
.lv-doctor>div{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--dsw-alias-border-l2)}
.lv-doctor>div:first-child{border-top:0;padding-top:0}
.lv-dot{width:20px;height:20px;border-radius:50%;corner-shape:round;display:grid;place-items:center;flex:none;font-size:11px}
.lv-dot{transition:background-color var(--lv-slow) var(--lv-ease),color var(--lv-slow) var(--lv-ease)}
.lv-dot.ok{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 15%,transparent);color:var(--dsw-alias-state-success-primary)}
.lv-dot.no{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-tertiary)}
/* lovideo 导演模式的输入框：只用宿主主题变量 */
.lvc-chip{display:inline-flex;align-items:center;gap:7px;height:32px;padding:0 11px;border-radius:999px;corner-shape:round;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;white-space:nowrap;cursor:pointer;flex:none;transition:background-color var(--lv-dur) var(--lv-ease)}
.lvc-chip:hover,.lvc-chip.on{background:var(--dsw-alias-interactive-bg-hover)}
.lvc-chip:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.lvc-style{padding-left:4px}
.lvc-style .lvc-spark{width:22px;height:22px;padding:3px;border-radius:6px;display:block;flex:none;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}
.lvc-link .lvc-spark{width:14px;height:14px}
.lvc-style img,.lvc-ph{width:28px;height:22px;border-radius:6px;object-fit:cover;display:block;background:var(--dsw-alias-interactive-bg-hover)}
.lvc-name{max-width:9em;overflow:hidden;text-overflow:ellipsis}
.lvc-dot{color:var(--dsw-alias-label-tertiary)}
.lvc-asp{color:var(--dsw-alias-label-secondary);font-size:12.5px}
.lvc-cv{color:var(--dsw-alias-label-tertiary);flex:none}
.lvc-dur{border-color:transparent;background:var(--dsw-alias-interactive-bg-hover)}
.lvc-dur:hover,.lvc-dur.on{background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover))}
.lvc-durv{display:inline-block;width:5.8em;text-align:left}
.lvc-mono{font-family:var(--ds-font-family-code,ui-monospace,monospace);font-variant-numeric:tabular-nums}
.lv-pop{animation:lv-in var(--lv-dur) var(--lv-ease-out)}
.lvc-panel{background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base));color:var(--dsw-alias-label-primary);border-radius:16px;box-shadow:0 0 0 .5px var(--dsw-alias-border-l3),var(--dsw-shadow-lv3);padding:14px;font-size:13.5px}
.lvc-h{font-size:12.5px;color:var(--dsw-alias-label-tertiary);margin-bottom:9px}
.lvc-seg{display:flex;gap:3px;padding:3px;border-radius:10px;background:var(--dsw-alias-interactive-bg-hover)}
.lvc-seg button{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;height:32px;white-space:nowrap;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;cursor:pointer}
.lvc-seg button.on{background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.lvc-seg button:disabled,.lvc-seg button.off{opacity:.4;cursor:default}
.lvc-fit{display:flex;align-items:center;gap:10px;min-height:20px;margin-top:10px;font-size:12px;line-height:20px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}
.lvc-plat{display:inline-flex;align-items:center;gap:4px}
.lvc-pi{display:inline-flex;flex:none;width:14px;height:14px;align-items:center;justify-content:center;border-radius:4px}
.lvc-pi i{width:9px;height:9px;background:#fff;-webkit-mask:center/contain no-repeat;mask:center/contain no-repeat}
.lvc-shape{display:inline-block;border:1.6px solid currentColor;border-radius:3px}
.lvc-link{display:flex;align-items:center;gap:6px;width:100%;margin-top:10px;padding:10px 2px 0;border:0;border-top:1px solid var(--dsw-alias-border-l2);background:none;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer;text-align:left}
.lvc-durpanel{width:380px;padding:14px 16px 12px}
.lvc-dhead{display:flex;align-items:center;justify-content:space-between;height:28px}
.lvc-dhead b{font-size:16px;font-weight:600}
.lvc-custom{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.lvc-custom input{width:52px;height:26px;border:1px solid var(--dsw-alias-border-l4);border-radius:8px;padding:0 8px;text-align:right;background:var(--dsw-alias-bg-base);color:inherit;font-size:13px;outline:0}
.lvc-custom input:focus{box-shadow:0 0 0 3px var(--dsw-alias-interactive-bg-hover)}
.lvc-custom input.bad{border-color:var(--dsw-alias-state-error-primary)}
.lvc-rng{position:relative;height:30px;margin-top:6px}
.lvc-tr{position:absolute;left:9px;right:9px;top:13px;height:5px;border-radius:3px;background:var(--dsw-alias-border-l2)}
.lvc-fill{position:absolute;left:9px;top:13px;height:5px;border-radius:3px;background:var(--dsw-alias-label-primary)}
.lvc-knob{position:absolute;top:6px;width:18px;height:18px;margin-left:-9px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-bg-base);box-shadow:0 0 0 1px var(--dsw-alias-border-l3,rgba(0,0,0,.12)),0 2px 6px rgba(0,0,0,.18);pointer-events:none}
.lvc-rng input{position:absolute;inset:0;width:100%;height:30px;margin:0;opacity:0;cursor:pointer}
.lvc-ticks{position:relative;height:18px;margin:0 9px;font-size:11.5px;color:var(--dsw-alias-label-tertiary)}
.lvc-ticks span{position:absolute;transform:translateX(-50%)}
.lvc-ticks span.on{color:var(--dsw-alias-label-primary);font-weight:600}
.lvc-durpanel p{margin:8px 0 0;line-height:1.55;font-size:12px}
/* 首页是上下居中的：风格墙浮在输入框下面、不占高度，切到「lovideo 导演」时输入框和标题一动不动 */
/* 「lovideo 导演」首页：输入框贴近顶部，风格墙铺满下面（高度由 Library 按窗口算好写进 --lvc-h，内容多少都不变，页面不会再跳） */
[data-composer-dock]:has(.lvc-lib){align-self:stretch;flex-wrap:wrap}
.lvc-lib{flex:1 1 100%;width:100%;margin-top:22px;text-align:left;animation:lv-fade var(--lv-slow) var(--lv-ease)}
.lvc-scroll{height:var(--lvc-h,320px);overflow:auto;overscroll-behavior:contain;padding:4px 4px 0;margin:0 -4px;scrollbar-gutter:stable}
.lvc-lhead{display:flex;align-items:center;gap:4px;margin-bottom:14px}
.lvc-tab{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 13px;border:0;border-radius:999px;corner-shape:round;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13.5px;cursor:pointer}
.lvc-tab:hover{background:var(--dsw-alias-interactive-bg-hover)}
.lvc-tab.on{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-label-primary));color:var(--dsw-alias-label-primary-inverted,#fff)}
.lvc-tab small{font-size:11.5px;opacity:.6}
.lvc-search{width:200px;height:32px}
.lvc-grid{--lv-min:190px;gap:18px 14px}
.lvc-new{display:grid;place-items:center;text-align:center;line-height:1.7;font-size:13px;color:var(--dsw-alias-label-secondary);background:transparent;border:1.5px dashed var(--dsw-alias-border-l4)}
.lvc-empty{grid-column:1/-1;text-align:center;padding:30px 0}
.lvc-foot{text-align:center;padding:18px 0 4px}
.lv-foot-more{margin-top:4px}
.lv-ext-link{color:var(--dsw-alias-state-business-primary,var(--dsw-alias-label-primary));text-decoration:underline;text-underline-offset:2px}
.lv-ext-link:hover{opacity:.8}
`

/**
 * 对话框：淡入、轻微弹出；Esc、点空白处都算取消；打开时焦点放在第一个按钮（通常是「取消」）上，免得误按回车。
 * 关闭时先播放淡出再卸载。actions 是底部按钮，从左到右。
 */
export function Dialog({ open, title, children, actions, onCancel }) {
  const [shown, setShown] = React.useState(open)
  const [leaving, setLeaving] = React.useState(false)
  const box = React.useRef(null)
  React.useEffect(() => {
    if (open) {
      setShown(true)
      setLeaving(false)
      return undefined
    }
    if (!shown) return undefined
    setLeaving(true)
    const t = setTimeout(() => setShown(false), 180)
    return () => clearTimeout(t)
  }, [open])
  React.useEffect(() => {
    if (!open) return undefined
    box.current?.querySelector('.acts button, .acts a')?.focus()
    const onKey = e => e.key === 'Escape' && onCancel?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onCancel])
  if (!shown) return null
  return (
    <div className={`lv-modal ${leaving ? 'out' : ''}`} onMouseDown={e => e.target === e.currentTarget && onCancel?.()}>
      <Styles />
      <div ref={box} className="lv-dialog" role="alertdialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {children}
        <div className="acts">{actions}</div>
      </div>
    </div>
  )
}

/** 确认对话框：「取消」+ 一个确认按钮 */
export function ConfirmDialog({ open, title, children, confirmText, danger, busy, onConfirm, onCancel }) {
  const t = useT()
  return (
    <Dialog open={open} title={title} onCancel={onCancel} actions={<>
      <button type="button" className="lv-btn" onClick={onCancel}>{t('common.cancel')}</button>
      <button type="button" className={`lv-btn ${danger ? 'danger' : 'pri'}`} disabled={busy} onClick={onConfirm}>{busy ? <Spin /> : null}{confirmText ?? t('common.ok')}</button>
    </>}>
      {children}
    </Dialog>
  )
}

export function Styles() {
  return <style>{CSS}</style>
}

/** lovideo 的标：和网站（lovideo.ai）用的是同一个图标 */
export function Mark({ size = 16 }) {
  const id = React.useId().replace(/:/g, '')
  return (
    <svg className="lv-mark" width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff8a3d" /><stop offset=".55" stopColor="#ff6b3d" /><stop offset="1" stopColor="#ff3d6e" /></linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".22" /><stop offset=".5" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill={`url(#${id}g)`} />
      <rect width="512" height="512" rx="116" fill={`url(#${id}s)`} />
      <path fill="#fff" stroke="#fff" strokeWidth="44" strokeLinejoin="round" d="M178 150 L370 262 L178 374 Z" />
      <path fill="#fff" d="M390 92 Q398 132 430 140 Q398 148 390 188 Q382 148 350 140 Q382 132 390 92 Z" />
    </svg>
  )
}

/** 开关：busy 时转圈且不能点 */
export function Switch({ checked, onChange, disabled, busy, label }) {
  return (
    <button type="button" role="switch" aria-checked={Boolean(checked)} aria-label={label} disabled={disabled || busy}
      className={`lv-switch ${checked ? 'on' : ''} ${busy ? 'busy' : ''}`} onClick={() => onChange(!checked)}>
      <i />
    </button>
  )
}

export function Badge({ tone, children }) {
  return <span className={`lv-badge ${tone || ''}`}>{children}</span>
}

export function Bar({ value }) {
  return <div className="lv-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((value || 0) * 100)}><i style={{ width: `${Math.round((value || 0) * 100)}%` }} /></div>
}

export function Spin() {
  return <span className="lv-spin" aria-hidden />
}

/** 长得像按钮的外部链接：点击本身就是用户操作，桌面版和网页版都会交给系统浏览器 */
export function LinkButton({ kind, size, href, children }) {
  return (
    <a className={`lv-btn ${kind || ''} ${size || ''}`} href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  )
}

/** 引导前往 lovideo.ai 查看更多风格与 3D 渲染（桌面版和网页版都由系统浏览器打开） */
export function MoreStylesOnWeb({ className }) {
  const t = useT()
  return (
    <span className={className}>
      {t('platform.moreWeb')}{' '}
      <a className="lv-ext-link" href="https://lovideo.ai/styles" target="_blank" rel="noopener noreferrer">
        lovideo.ai
      </a>
    </span>
  )
}

export function Button({ kind, size, busy, children, ...rest }) {
  return (
    <button type="button" className={`lv-btn ${kind || ''} ${size || ''}`} disabled={busy || rest.disabled} {...rest}>
      {busy ? <Spin /> : null}
      {children}
    </button>
  )
}

/** 带字幕的播放器：字幕是成片时间线上的，叠在画面上显示（成片本身不烧字幕） */
/* ---------- 倍速：和 lovideo 网站一样五档，点一下换下一档 ---------- */

export const PLAYER_RATES = [0.5, 1, 1.5, 2, 3]
// 同一页面里换片子时沿用上次选的倍速
let lastRate = 1

/** 倍速状态：把倍速设到给定的几个媒体元素上（视频，以及要跟着一起变速的配音） */
export function usePlaybackRate(...refs) {
  const [rate, setRate] = React.useState(lastRate)
  const apply = React.useCallback(() => {
    for (const r of refs) if (r.current) r.current.defaultPlaybackRate = r.current.playbackRate = rate
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rate])
  React.useEffect(apply, [apply])
  const next = () => {
    const at = PLAYER_RATES.indexOf(rate)
    const r = at < 0 ? 1 : PLAYER_RATES[(at + 1) % PLAYER_RATES.length]
    lastRate = r
    setRate(r)
  }
  return { rate, next, apply }
}

export function SpeedButton({ rate, onNext }) {
  const t = useT()
  return <button type="button" className="lv-speed" title={t('player.speed')} onClick={onNext}>{rate}×</button>
}

export function Player({ src, poster, subtitles, hidden, portrait, autoPlay }) {
  const [t, setT] = React.useState(0)
  const video = React.useRef(null)
  const speed = usePlaybackRate(video)
  const seekable = useSeekableSrc(src)
  const play = seekable.src
  // 成片换了新版本（比如切了配音、配乐开关重新拼过），或换成了能拖动的本地副本：接着原来的位置和播放状态，不从头播
  const last = React.useRef({ src: play, time: 0, playing: false })
  const loaded = e => {
    speed.apply()
    const v = e.currentTarget
    if (last.current.src !== play) {
      if (last.current.time > 0) v.currentTime = Math.min(last.current.time, Math.max(0, (v.duration || 0) - 0.1))
      if (last.current.playing) v.play().catch(() => {})
      last.current.src = play
    }
    seekable.check(v)
  }
  const cap = !hidden && (subtitles || []).find(s => t >= s.start && t < s.end)
  return (
    <div className={`lv-player ${portrait ? 'p' : ''}`}>
      <video ref={video} src={play} poster={poster || undefined} controls playsInline preload="metadata" autoPlay={autoPlay}
        onLoadedMetadata={loaded}
        onPlay={() => (last.current.playing = true)} onPause={e => { if (!e.currentTarget.ended && e.currentTarget.src.endsWith(last.current.src || '')) last.current.playing = false }}
        onTimeUpdate={e => { setT(e.currentTarget.currentTime); last.current.time = e.currentTarget.currentTime }} />
      {cap ? <div className="lv-cap"><span>{cap.text}</span></div> : null}
      <SpeedButton rate={speed.rate} onNext={speed.next} />
    </div>
  )
}

/**
 * 让成片能拖动进度条。DeepSeek Harness 桌面版转发插件的文件时去掉了 content-length，
 * 播放器因此不知道文件多大、拖不动（网页版没有这个问题）。播放时发现拖不动，就在后台把整个文件读进内存，
 * 读完换成本地副本接着播；能拖动时什么都不做。
 */
function useSeekableSrc(src) {
  const [need, setNeed] = React.useState(null)
  const [copy, setCopy] = React.useState(null)
  React.useEffect(() => {
    if (!src || need !== src) return undefined
    let url = null
    const ctl = new AbortController()
    fetch(src, { signal: ctl.signal })
      .then(r => (r.ok ? r.blob() : null))
      .then(b => {
        if (!b || ctl.signal.aborted) return
        url = URL.createObjectURL(b)
        setCopy({ for: src, url })
      })
      .catch(() => {})
    return () => {
      ctl.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [need, src])
  const local = copy && copy.for === src ? copy.url : null
  return {
    src: local || src,
    check(v) {
      if (local || need === src) return
      const d = v.duration
      if (Number.isFinite(d) && d > 1 && (!v.seekable.length || v.seekable.end(0) < d - 0.5)) setNeed(src)
    },
  }
}

/** 作品画幅对应的画框：横版不加，9:16 是 true，3:4 是 '3:4'（Media、Player 的 portrait 参数） */
export const portraitOf = aspect => (aspect === '3:4' ? '3:4' : aspect === '9:16')

export function Media({ src, portrait, chip, chipRight, children, style }) {
  return (
    <div className={`lv-media ${portrait === '3:4' ? 'p34' : portrait ? 'p' : ''}`} style={style}>
      {src ? <img src={src} alt="" loading="lazy" /> : null}
      {chip ? <span className="lv-chip">{chip}</span> : null}
      {chipRight ? <span className="lv-chip r">{chipRight}</span> : null}
      {children}
    </div>
  )
}

/* ---------- 悬停预览：鼠标停在卡片上约 0.15 秒才开始播，离开就停；全页同一时间只播一个 ---------- */

let activeStop = null

export function useHoverPreview(src) {
  const [playing, setPlaying] = React.useState(false)
  const timer = React.useRef(null)
  const stopRef = React.useRef(null)
  if (!stopRef.current) {
    stopRef.current = () => {
      clearTimeout(timer.current)
      setPlaying(false)
      if (activeStop === stopRef.current) activeStop = null
    }
  }
  const stop = stopRef.current
  const start = e => {
    // 只认鼠标；用户设了「减少动态效果」就不自动播
    if (!src || e.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (activeStop && activeStop !== stop) activeStop()
      activeStop = stop
      setPlaying(true)
    }, 150)
  }
  React.useEffect(() => stop, [stop])
  return { playing, stop, bind: { onPointerEnter: start, onPointerLeave: stop } }
}

/** 放在 Media 里：画面出来之前保持透明，不会闪一下黑；竖版视频放进横版框里完整显示，不裁切 */
export function HoverVideo({ src, onFail }) {
  const [ready, setReady] = React.useState(false)
  return (
    <video className={`lv-hv ${ready ? 'on' : ''}`} src={src} muted loop autoPlay playsInline aria-hidden="true"
      onLoadedMetadata={e => {
        const v = e.currentTarget
        v.style.objectFit = v.videoWidth < v.videoHeight ? 'contain' : 'cover'
      }}
      onPlaying={() => setReady(true)} onError={onFail} />
  )
}

// 作品状态：[字典键, 颜色]
const STATUS = {
  draft: ['status.draft', 'info'],
  producing: ['status.producing', 'warn'],
  paused: ['status.paused', ''],
  done: ['status.done', 'ok'],
  failed: ['status.failed', 'err'],
}

export function StatusBadge({ status }) {
  const t = useT()
  const [key, tone] = STATUS[status] || [null, '']
  return <Badge tone={tone}>{key ? t(key) : status}</Badge>
}

const STEP = { voicing: 'step.voicing', preparing: 'step.preparing', drawing: 'step.drawing', assembling: 'step.assembling', done: 'step.done', paused: 'step.paused', failed: 'step.failed' }
const SEG = { wait: 'seg.wait', draw: 'seg.draw', render: 'seg.render', failed: 'seg.failed' }

/** 制作进行到哪一步、某一段在做什么：认不出的状态照原样显示；段做完时不写字（done 返回空） */
export const stepLabel = s => (STEP[s] ? t(STEP[s]) : s)
export const segLabel = s => (s === 'done' ? '' : SEG[s] ? t(SEG[s]) : s)

/** 片长：30 秒、1 分 30 秒、2 分钟（输入框和分镜卡共用） */
export const durLabel = n => (n < 60 ? t('dur.sec', { n }) : n % 60 ? t('dur.minSec', { m: Math.floor(n / 60), s: n % 60 }) : t('dur.min', { m: n / 60 }))

export { fmtSec }
