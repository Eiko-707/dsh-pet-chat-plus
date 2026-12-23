/**
 * 桌宠常驻对话窗（dsh-maid-chat desktop patch）
 *
 * 作用：把 dsh-pet 桌面渲染端那个「点一下、说一句、关掉」的一次性对话弹窗，
 * 换成常驻、可滚动、带历史、发完不关的聊天窗。
 *
 * 做法：不修改 @generated 的 shared-core.js，而是在它之后覆盖
 * `PetShared.mountChatDialog`。菜单里的「对话」、悬停按 L 都走
 * `showChatFromMenu()` → `S.mountChatDialog(...)`，覆盖后自动生效。
 *
 * 返回对象必须与宿主期望同形（menu.js / sprite.js / init.js 会调）：
 *   { el, close(), flash(text), setImageFile(file), setEncoded(enc), startHear(), stopHear() }
 * 且根节点必须带 `.dsh-pet-chat` —— 穿透窗口靠这个选择器收集可点击矩形
 * （见 sprite/input.js: syncInputRegions() 的 controls 列表）。
 */
(function () {
  'use strict';

  var S = window.PetShared;
  if (!S || typeof S.mountChatDialog !== 'function') {
    console.warn('[dsh-maid-chat] 没找到 PetShared.mountChatDialog，跳过覆盖（桌宠对话保持原样）');
    return;
  }

  var CSS_ID = 'dsh-maid-chat-css';
  var PANEL_W = 328;
  var PANEL_H = 436;
  var HISTORY_ROUNDS = 40;
  var SEND_TIMEOUT_MS = 90000;
  /* 她的名字：GitHub 用户想换成自己的，改这一行就行；也可以在窗里双击标题当场改。
   * 优先级：用户改过的（localStorage / dsh-maid-memory.json 的 petName） > DEFAULT_NAME */
  var DEFAULT_NAME = '大肥鱼';
  var NAME_KEY = 'dsh-maid-chat/name-v1';
  var NAME_LIMIT = 16;
  var SUBTITLE = '';

  /* ---- 本项目的“独特功能”用到的常量 ---- */
  var THEME_KEY = 'dsh-maid-chat/theme-v1';
  var AFFINITY_KEY = 'dsh-maid-chat/affinity-v1';
  var MEMORY_KEY = 'dsh-maid-chat/memory-v1';
  var THEMES = ['light', 'night', 'sakura'];
  var THEME_LABEL = { light: '浅蓝', night: '夜色', sakura: '樱粉' };
  /* 斜杠快捷指令：一条消息替代一长句，点一下就发 */
  var QUICK = [
    { key: '位置', emoji: '📍', text: '', special: 'pos' },
    { key: '摸头', emoji: '🫳', text: '来，摸摸头～' },
    { key: '投喂', emoji: '🍰', text: '给你带了小蛋糕，张嘴～' },
    { key: '抱抱', emoji: '🫂', text: '过来抱一下。' },
    { key: '夸夸', emoji: '✨', text: '夸夸我今天的表现吧。' },
    { key: '晚安', emoji: '🌙', text: '该睡觉啦，晚安。' },
    { key: '早安', emoji: '☀️', text: '早安，今天也要加油哦。' },
    { key: '讲故事', emoji: '📖', text: '讲个短故事哄我睡觉吧。' },
    { key: '唱歌', emoji: '🎵', text: '唱首歌给我听。' },
    { key: '心情', emoji: '💭', text: '你现在心情怎么样？' },
    { key: '去角落', emoji: '🪑', text: '你先找个角落待着去，我在忙。' },
    { key: '回来', emoji: '↩️', text: '回来吧，别躲着了。' },
    { key: '总结这页', emoji: '📝', text: '看一眼我屏幕中间这块，把知识点用 3-5 条列出来，每条一行，别客套。' },
    { key: '讲解术语', emoji: '🔎', text: '看一眼我屏幕中间这块，把里面出现的专业术语用大白话各解释一句。' },
  ];
  var MOOD_LABEL = { calm: '安静', happy: '开心', shy: '害羞', sleepy: '困困', angry: '有点气', proud: '得意' };
  /* 取景方案：正中间一块，或四宫格里的一块（都是原像素，不走整屏压缩） */
  var REGIONS = [
    { id: 'center', label: '中间', fx: 0.225, fy: 0.225, fw: 0.55, fh: 0.55, hint: '屏幕中间' },
    { id: 'tl', label: '左上', fx: 0, fy: 0, fw: 0.5, fh: 0.5, hint: '左上角' },
    { id: 'tr', label: '右上', fx: 0.5, fy: 0, fw: 0.5, fh: 0.5, hint: '右上角' },
    { id: 'bl', label: '左下', fx: 0, fy: 0.5, fw: 0.5, fh: 0.5, hint: '左下角' },
    { id: 'br', label: '右下', fx: 0.5, fy: 0.5, fw: 0.5, fh: 0.5, hint: '右下角' },
  ];
  /* 情绪判定：纯本地关键词，不额外调用模型，零延迟零成本 */
  var MOOD_RULES = [
    { mood: 'angry', words: ['生气', '哼', '讨厌', '不理你', '过分', '气死'] },
    { mood: 'sleepy', words: ['困', '睡', '晚安', '哈欠', 'zzz', '迷迷糊糊'] },
    { mood: 'shy', words: ['害羞', '脸红', '不好意思', '人家', '羞', '别、别'] },
    { mood: 'proud', words: ['当然', '厉害', '得意', '哼哼', '才不会', '嘻嘻'] },
    { mood: 'happy', words: ['哈哈', '开心', '高兴', '好耶', '太好了', '喜欢', '嘿嘿', '欢迎'] },
  ];

  var CSS = [
    /* 覆盖 .dsh-pet-chat 的默认尺寸，其余外观沿用 shared-core 注入的 CHAT_CSS */
    '.dsh-pet-chat.dsh-maid-chat{width:' + PANEL_W + 'px;max-width:none;height:' + PANEL_H + 'px;max-height:none;',
    'overflow:hidden;border-radius:14px;box-shadow:0 18px 48px rgba(20,40,90,.28);',
    'border:1px solid rgba(70,120,220,.22);background:linear-gradient(180deg,#fbfdff 0%,#f3f7ff 100%);',
    /* 宠物把全局字体换成了手写体，聊天气泡要读得清楚：这里显式压回常规中文字体 */
    'font-family:"Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans SC",system-ui,-apple-system,"Segoe UI",sans-serif;',
    'letter-spacing:0;font-weight:400}',

    '.dsh-maid-head{display:flex;align-items:center;gap:8px;padding:9px 10px 9px 11px;flex:0 0 auto;',
    'border-bottom:1px solid rgba(70,120,220,.14);background:linear-gradient(180deg,rgba(226,238,255,.95),rgba(240,246,255,.9))}',
    '.dsh-maid-dot{width:26px;height:26px;border-radius:50%;flex:0 0 auto;',
    'background:radial-gradient(circle at 32% 28%,#cfe4ff 0%,#7fb4ff 45%,#3f79e0 100%);',
    'box-shadow:inset 0 -2px 4px rgba(0,40,110,.25),0 1px 3px rgba(30,70,160,.28)}',
    '.dsh-maid-titlebox{display:flex;flex-direction:column;min-width:0;flex:1 1 auto}',
    '.dsh-maid-title{font-size:14px;font-weight:600;color:#1f3358;line-height:1.25;',
    'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;',
    'font-family:"ShangshouSoftCandy","Microsoft YaHei UI","Microsoft YaHei",sans-serif}',
    '.dsh-maid-sub{font-size:11px;color:rgba(40,70,130,.55);line-height:1.2;margin-top:1px;',
    'white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.dsh-maid-iconbtn{flex:0 0 auto;width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;',
    'border:none;border-radius:7px;background:transparent;color:rgba(30,60,120,.6);font-size:15px;line-height:1;',
    'cursor:pointer;transition:background .15s,color .15s}',
    '.dsh-maid-iconbtn:hover{background:rgba(60,110,200,.14);color:rgba(25,55,110,.95)}',
    '.dsh-maid-iconbtn:disabled{opacity:.4;cursor:default}',

    '.dsh-maid-list{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:10px 10px 4px;',
    'display:flex;flex-direction:column;gap:8px;scrollbar-width:thin;scrollbar-color:rgba(60,110,200,.28) transparent;',
    'user-select:text}',
    '.dsh-maid-list::-webkit-scrollbar{width:8px}',
    '.dsh-maid-list::-webkit-scrollbar-thumb{background:rgba(60,110,200,.24);border-radius:4px;',
    'border:2px solid transparent;background-clip:content-box}',
    '.dsh-maid-list::-webkit-scrollbar-track{background:transparent}',

    '.dsh-maid-row{display:flex;flex-direction:column;max-width:100%}',
    '.dsh-maid-row.user{align-items:flex-end}',
    '.dsh-maid-row.assistant{align-items:flex-start}',
    '.dsh-maid-who{font-size:10px;color:rgba(40,70,130,.45);margin:0 4px 2px}',
    '.dsh-maid-msg{padding:7px 10px;border-radius:11px;font-size:13.5px;line-height:1.55;',
    'white-space:pre-wrap;overflow-wrap:anywhere;max-width:86%;box-shadow:0 1px 2px rgba(25,55,110,.08)}',
    '.dsh-maid-row.user .dsh-maid-msg{background:linear-gradient(180deg,#4a86ee,#376fdb);color:#fff;border-bottom-right-radius:4px}',
    '.dsh-maid-row.assistant .dsh-maid-msg{background:#fff;color:#20304d;border:1px solid rgba(70,120,220,.16);border-bottom-left-radius:4px}',
    '.dsh-maid-row.assistant.pending .dsh-maid-msg{color:rgba(40,70,130,.6);font-style:italic}',

    '.dsh-maid-empty{margin:auto;padding:18px 14px;text-align:center;font-size:12.5px;color:rgba(40,70,130,.5);line-height:1.7}',

    '.dsh-maid-foot{flex:0 0 auto;border-top:1px solid rgba(70,120,220,.14);padding:8px 9px 9px;',
    'background:linear-gradient(180deg,rgba(244,248,255,.98),rgba(236,243,255,.98))}',
    '.dsh-maid-attach{display:none;align-items:center;gap:6px;margin-bottom:6px}',
    '.dsh-maid-attach[data-on="1"]{display:flex}',
    '.dsh-maid-thumb{width:34px;height:34px;object-fit:cover;border-radius:6px;border:1px solid rgba(70,120,220,.25)}',
    '.dsh-maid-attach-x{border:none;background:rgba(60,110,200,.1);border-radius:6px;color:rgba(30,60,120,.7);',
    'font-size:12px;line-height:1;padding:4px 6px;cursor:pointer}',
    '.dsh-maid-attach-x:hover{background:rgba(60,110,200,.2)}',
    '.dsh-maid-inputwrap{display:flex;align-items:flex-end;gap:6px;background:#fff;border-radius:11px;',
    'border:1px solid rgba(70,120,220,.22);padding:2px 4px 2px 2px;transition:border-color .15s,box-shadow .15s}',
    '.dsh-maid-inputwrap:focus-within{border-color:rgba(70,130,240,.62);box-shadow:0 0 0 3px rgba(70,130,240,.13)}',
    '.dsh-maid-input{flex:1 1 auto;min-width:0;border:none;outline:none;background:transparent;resize:none;',
    'padding:7px 8px;font-size:13.5px;line-height:1.5;color:#20304d;font-family:inherit;',
    'max-height:104px;min-height:34px;overflow-y:auto;user-select:text;white-space:pre-wrap;overflow-wrap:anywhere}',
    '.dsh-maid-input::placeholder{color:rgba(40,70,130,.42)}',
    '.dsh-maid-input:disabled{opacity:.55}',
    '.dsh-maid-send{flex:0 0 auto;height:30px;padding:0 12px;border:none;border-radius:8px;cursor:pointer;',
    'background:linear-gradient(180deg,#4a86ee,#3568d4);color:#fff;font-size:12.5px;font-weight:600;',
    'transition:filter .15s,opacity .15s}',
    '.dsh-maid-send:hover{filter:brightness(1.06)}',
    '.dsh-maid-send:disabled{opacity:.45;cursor:default;filter:none}',
    '.dsh-maid-tools{display:flex;align-items:center;gap:6px;margin-top:5px;min-height:14px}',
    /* 提示条：绝对定位浮在输入区上方，不再参与布局 —— 再长的提示也撑不大面板 */
    '.dsh-maid-err{position:absolute;left:12px;right:12px;bottom:118px;z-index:8;display:none;',
    'padding:7px 10px 7px 25px;border-radius:11px;font-size:11.5px;line-height:1.5;text-align:left;',
    'color:#3d5e93;background:rgba(246,250,255,.97);border:1px solid rgba(120,160,220,.4);',
    'box-shadow:0 10px 24px rgba(28,58,120,.16);white-space:pre-wrap;overflow-wrap:anywhere;',
    'pointer-events:auto;cursor:default;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}',
    '.dsh-maid-err[data-on="1"]{display:-webkit-box;animation:dmc-toast-in .18s ease-out}',
    /* 带了图片时输入区变高，提示条跟着上移，避免压住缩略图 */
    '.dsh-maid-chat[data-attach="1"] .dsh-maid-err{bottom:158px}',
    '@keyframes dmc-toast-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}',
    '.dsh-maid-err::before{content:"";position:absolute;left:9px;top:11px;width:8px;height:8px;border-radius:50%;',
    'background:linear-gradient(180deg,#8fb8ff,#4b7fe0);box-shadow:0 0 0 3px rgba(110,155,230,.16)}',
    '.dsh-maid-hint{margin-left:auto;flex:1 1 auto;text-align:right;font-size:10.5px;',
    'color:rgba(40,70,130,.4);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',

    /* 麦克风：默认灰，录音时红并轻微脉动，识别中禁用 */
    '.dsh-maid-mic{flex:0 0 auto;width:32px;height:32px;margin-left:2px;display:inline-flex;align-items:center;',
    'justify-content:center;border:none;border-radius:9px;background:rgba(70,120,220,.1);font-size:15px;line-height:1;',
    'cursor:pointer;transition:background .15s,transform .1s;user-select:none;-webkit-user-select:none}',
    '.dsh-maid-mic:hover{background:rgba(70,120,220,.2)}',
    '.dsh-maid-mic[data-hear="recording"]{background:linear-gradient(180deg,#f2796b,#d9503f);box-shadow:0 0 0 3px rgba(217,80,63,.18)}',
    '.dsh-maid-mic:disabled{opacity:.45;cursor:default}',
    '.dsh-maid-send.stop{background:linear-gradient(180deg,#f2796b,#d9503f)}',

    /* 回到最新 */
    '.dsh-maid-pill{position:absolute;right:12px;bottom:118px;z-index:2;border:none;border-radius:999px;',
    'padding:5px 11px;font-size:11px;color:#fff;background:rgba(60,105,200,.82);cursor:pointer;',
    'box-shadow:0 4px 12px rgba(30,60,140,.28);display:none}',
    '.dsh-maid-pill[data-on="1"]{display:block}',

    '.dsh-maid-retry{border:none;border-radius:7px;padding:3px 9px;font-size:11px;cursor:pointer;',
    'background:rgba(70,120,220,.14);color:#2b58b8;margin-left:auto;display:none}',
    '.dsh-maid-retry[data-on="1"]{display:inline-block}',
    '.dsh-maid-retry:hover{background:rgba(70,120,220,.24)}',

    /* ---------------- 主题（浅蓝 / 夜色 / 樱粉） ---------------- */
    '.dsh-maid-foot{position:relative}',
    '.dsh-maid-chat[data-theme="night"]{background:linear-gradient(180deg,#171d29 0%,#11151f 100%);',
    'border-color:rgba(110,150,220,.3);box-shadow:0 18px 48px rgba(0,0,0,.6)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-head{background:linear-gradient(180deg,rgba(38,48,68,.98),rgba(28,36,54,.96));',
    'border-bottom-color:rgba(110,150,220,.22)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-title{color:#dbe6ff}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-sub,',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-who{color:rgba(190,210,245,.55)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-iconbtn{color:rgba(190,210,245,.72)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-iconbtn:hover{background:rgba(120,160,230,.18);color:#eaf1ff}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-row.assistant .dsh-maid-msg{background:#222c40;color:#e6edfb;',
    'border-color:rgba(110,150,220,.28)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-foot{background:linear-gradient(180deg,rgba(28,36,54,.98),rgba(22,28,42,.99));',
    'border-top-color:rgba(110,150,220,.22)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-inputwrap{background:#1b2333;border-color:rgba(110,150,220,.32)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-input{color:#e6edfb}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-input::placeholder{color:rgba(190,210,245,.38)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-empty,',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-hint{color:rgba(190,210,245,.4)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-mic{background:rgba(120,160,230,.14)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-slash{background:#1b2333;border-color:rgba(110,150,220,.35)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-slash-item{color:#cfdcf7}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-slash-item[data-sel="1"]{background:rgba(120,160,230,.2)}',

    '.dsh-maid-chat[data-theme="sakura"]{background:linear-gradient(180deg,#fffbfd 0%,#ffeef5 100%);',
    'border-color:rgba(235,120,160,.32);box-shadow:0 18px 48px rgba(160,40,80,.2)}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-head{background:linear-gradient(180deg,rgba(255,226,238,.98),rgba(255,240,246,.96));',
    'border-bottom-color:rgba(235,120,160,.24)}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-title{color:#7a2c47}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-sub,',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-who{color:rgba(150,70,100,.6)}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-dot{background:radial-gradient(circle at 32% 28%,#ffd9e6 0%,#f79ec0 45%,#e2598c 100%)}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-row.user .dsh-maid-msg{background:linear-gradient(180deg,#f58bb2,#e5668f)}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-send{background:linear-gradient(180deg,#f58bb2,#e5668f)}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-mic{background:rgba(235,120,160,.14)}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-foot{background:linear-gradient(180deg,rgba(255,240,246,.98),rgba(255,232,242,.99));',
    'border-top-color:rgba(235,120,160,.24)}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-inputwrap{border-color:rgba(235,120,160,.34)}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-inputwrap:focus-within{border-color:rgba(235,110,155,.7);box-shadow:0 0 0 3px rgba(235,120,160,.16)}',

    /* ---------------- 情绪：只改头像光晕，不动布局 ---------------- */
    '.dsh-maid-dot{transition:background .45s,box-shadow .45s}',
    '.dsh-maid-dot[data-mood="happy"]{background:radial-gradient(circle at 32% 28%,#ffe9b0 0%,#ffc44d 45%,#f29915 100%);',
    'box-shadow:inset 0 -2px 4px rgba(120,70,0,.25),0 0 0 3px rgba(255,190,60,.24)}',
    '.dsh-maid-dot[data-mood="shy"]{background:radial-gradient(circle at 32% 28%,#ffd7e5 0%,#ff9dbd 45%,#e9618f 100%);',
    'box-shadow:inset 0 -2px 4px rgba(130,30,70,.22),0 0 0 3px rgba(255,140,180,.22)}',
    '.dsh-maid-dot[data-mood="sleepy"]{background:radial-gradient(circle at 32% 28%,#d8dcf5 0%,#9aa6d8 45%,#5f6c9e 100%);',
    'box-shadow:inset 0 -2px 4px rgba(30,40,90,.25),0 0 0 3px rgba(120,140,200,.2)}',
    '.dsh-maid-dot[data-mood="angry"]{background:radial-gradient(circle at 32% 28%,#ffcfc4 0%,#f57a63 45%,#cf3b22 100%);',
    'box-shadow:inset 0 -2px 4px rgba(120,20,0,.3),0 0 0 3px rgba(230,90,60,.24)}',
    '.dsh-maid-dot[data-mood="proud"]{background:radial-gradient(circle at 32% 28%,#d9ffe9 0%,#69dd9e 45%,#22a86a 100%);',
    'box-shadow:inset 0 -2px 4px rgba(0,80,40,.25),0 0 0 3px rgba(60,200,140,.22)}',

    /* ---------------- 斜杠快捷指令浮层 ---------------- */
    '.dsh-maid-slash{position:absolute;left:9px;right:9px;bottom:100%;margin-bottom:6px;z-index:5;display:none;',
    'flex-direction:column;gap:1px;background:#fff;border:1px solid rgba(70,120,220,.25);border-radius:11px;',
    'box-shadow:0 14px 32px rgba(25,55,110,.22);padding:4px;max-height:180px;overflow-y:auto}',
    '.dsh-maid-slash[data-on="1"]{display:flex}',
    '.dsh-maid-slash-item{display:flex;align-items:center;gap:7px;border:none;background:transparent;',
    'text-align:left;padding:6px 8px;border-radius:7px;font-size:12.5px;color:#25385c;cursor:pointer;',
    'font-family:inherit;line-height:1.3}',
    '.dsh-maid-slash-item[data-sel="1"]{background:rgba(70,120,220,.16)}',
    '.dsh-maid-slash-item:hover{background:rgba(70,120,220,.1)}',
    '.dsh-maid-slash-text{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.dsh-maid-slash-key{flex:0 0 auto;font-size:10.5px;color:rgba(40,70,130,.45)}',
    /* 位置浮层：五个角按钮排成网格，点一下就过去 */
    '.dsh-maid-pos[data-on="1"]{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px}',
    '.dsh-maid-pos .dsh-maid-slash-item{justify-content:center;padding:8px 4px;font-size:12px}',
    '.dsh-maid-pos .dsh-maid-slash-item[data-wide="1"]{grid-column:1 / -1;color:var(--dsw-alias-text-secondary)}',
    '.dsh-maid-watch[data-hidden="1"]{display:none}',
    /* 记忆条：一行字，点开是话题清单 */
    '.dsh-maid-memor{flex:0 0 auto;padding:10px 12px 2px;cursor:pointer}',
    '.dsh-maid-memor-text{font-size:11.5px;color:rgba(40,70,130,.62);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.dsh-maid-memor-more{display:none;margin-top:6px;font-size:11px;line-height:1.55;color:rgba(40,70,130,.55);white-space:pre-wrap}',
    '.dsh-maid-memor[data-open="1"] .dsh-maid-memor-more{display:block}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-memor-text{color:rgba(180,200,235,.6)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-memor-more{color:rgba(180,200,235,.5)}',

    /* ---------------- 看屏幕 / 盯屏 ---------------- */
    '.dsh-maid-iconbtn[data-on="1"]{background:rgba(60,190,130,.2);color:#166b47}',
    '.dsh-maid-watch{flex:0 0 auto;border:none;border-radius:999px;padding:2px 9px;font-size:10.5px;',
    'cursor:pointer;font-family:inherit;white-space:nowrap;background:rgba(70,120,220,.1);color:rgba(35,65,125,.78)}',
    '.dsh-maid-watch:hover{background:rgba(70,120,220,.2)}',
    '.dsh-maid-watch[data-on="1"]{background:linear-gradient(180deg,#7fd6a8,#3fae7a);color:#fff;',
    'box-shadow:0 0 0 3px rgba(60,190,130,.16)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-watch{background:rgba(120,160,230,.16);color:rgba(200,220,250,.8)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-watch[data-on="1"]{background:linear-gradient(180deg,#7fd6a8,#2f8f63);color:#06231a}',

    /* ================= 外观打磨（2.4） ================= */
    /* 头像换成「大肥鱼」：一枚圆角小徽章 + 内联 SVG；主题/情绪只改 CSS 变量，不换图 */
    '.dsh-maid-dot{width:30px;height:30px;border-radius:11px;overflow:hidden;',
    'display:flex;align-items:center;justify-content:center;',
    'background:radial-gradient(circle at 50% 118%,#d8e8ff 0%,#eef5ff 68%,#f8fbff 100%);',
    'box-shadow:inset 0 0 0 1px rgba(96,145,228,.3),0 2px 7px rgba(30,70,160,.18)}',
    '.dsh-maid-whale{width:27px;height:27px;display:block;pointer-events:none;',
    'transition:filter .45s,transform .45s}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-dot{background:radial-gradient(circle at 50% 118%,#ffdbe8 0%,#fff0f6 70%,#fffafc 100%)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-dot{background:radial-gradient(circle at 50% 118%,#26334c 0%,#1d2739 70%,#1a2230 100%);',
    'box-shadow:inset 0 0 0 1px rgba(120,160,230,.34),0 2px 7px rgba(0,0,0,.4)}',
    /* 情绪：只换鱼的配色 + 一圈光晕 */
    '.dsh-maid-dot[data-mood="happy"]{--dmc-whale-1:#ffd98a;--dmc-whale-2:#ef9f22;',
    'background:radial-gradient(circle at 50% 118%,#fff0cc 0%,#fffaf0 72%);',
    'box-shadow:inset 0 0 0 1px rgba(238,166,40,.45),0 0 0 3px rgba(255,196,70,.18)}',
    '.dsh-maid-dot[data-mood="shy"]{--dmc-whale-1:#ffc3d8;--dmc-whale-2:#e8678f;',
    'background:radial-gradient(circle at 50% 118%,#ffe2ec 0%,#fff7fa 72%);',
    'box-shadow:inset 0 0 0 1px rgba(232,110,150,.42),0 0 0 3px rgba(255,150,190,.18)}',
    '.dsh-maid-dot[data-mood="sleepy"]{--dmc-whale-1:#c8d2f0;--dmc-whale-2:#7c88b4;',
    'background:radial-gradient(circle at 50% 118%,#e6eafb 0%,#f6f8ff 72%)}',
    '.dsh-maid-dot[data-mood="angry"]{--dmc-whale-1:#ffbfae;--dmc-whale-2:#e0603f;',
    'background:radial-gradient(circle at 50% 118%,#ffe3da 0%,#fff7f4 72%);',
    'box-shadow:inset 0 0 0 1px rgba(224,96,63,.42),0 0 0 3px rgba(240,110,80,.16)}',
    '.dsh-maid-dot[data-mood="proud"]{--dmc-whale-1:#a9f0c6;--dmc-whale-2:#2fa86b;',
    'background:radial-gradient(circle at 50% 118%,#d8fbe8 0%,#f4fffa 72%);',
    'box-shadow:inset 0 0 0 1px rgba(47,168,107,.4),0 0 0 3px rgba(70,205,140,.16)}',

    /* 面板：更柔的边、双层阴影、顶部内高光（relative 供浮动提示条定位） */
    '.dsh-pet-chat.dsh-maid-chat{position:relative;border-radius:16px;border:1px solid rgba(90,140,225,.22);',
    'box-shadow:0 22px 56px rgba(20,40,90,.26),0 2px 6px rgba(20,40,90,.1),inset 0 1px 0 #fff}',
    /* 提示条的错误态：柔和的珊瑚色，不用刺眼的纯红 */
    '.dsh-maid-err[data-kind="err"]{color:#a2503f;background:rgba(255,247,245,.98);',
    'border-color:rgba(233,155,140,.5);box-shadow:0 10px 24px rgba(175,72,50,.16)}',
    '.dsh-maid-err[data-kind="err"]::before{background:linear-gradient(180deg,#f2a08c,#d4654b);',
    'box-shadow:0 0 0 3px rgba(226,120,95,.16)}',
    '.dsh-maid-err[data-kind="ok"]::before{background:linear-gradient(180deg,#9fe0b4,#3fa96b);',
    'box-shadow:0 0 0 3px rgba(80,190,130,.16)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-err{background:rgba(34,50,80,.97);color:#c6d7f1;',
    'border-color:rgba(110,150,210,.42)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-err[data-kind="err"]{background:rgba(64,38,34,.97);',
    'color:#f2bdb0;border-color:rgba(205,115,92,.46)}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-err{background:rgba(255,248,252,.97);color:#8f4a6a;',
    'border-color:rgba(232,166,198,.46)}',
    '.dsh-maid-head{padding:10px 10px 10px 11px;gap:9px}',
    '.dsh-maid-title{font-size:14.5px;letter-spacing:.2px}',
    '.dsh-maid-title.is-editing{outline:none;border-radius:6px;background:#fff;',
    'box-shadow:0 0 0 2px rgba(70,130,240,.45);padding:1px 5px;margin:-1px -5px;cursor:text;',
    'text-overflow:clip;overflow:visible}',
    '.dsh-maid-sub{font-size:10.8px;letter-spacing:.1px}',

    /* 消息：圆角加大、出现时淡入、气泡小尾巴 */
    '.dsh-maid-list{gap:9px;padding:12px 11px 6px}',
    '.dsh-maid-row{animation:dmc-rise .22s ease-out both}',
    '@keyframes dmc-rise{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}',
    '.dsh-maid-msg{border-radius:13px;padding:8px 11px;font-size:13.5px;line-height:1.6}',
    '.dsh-maid-row.user .dsh-maid-msg{border-bottom-right-radius:5px;',
    'box-shadow:0 3px 10px rgba(45,95,200,.24)}',
    '.dsh-maid-row.assistant .dsh-maid-msg{border-bottom-left-radius:5px;',
    'box-shadow:0 2px 8px rgba(30,60,120,.1)}',
    '.dsh-maid-who{font-size:10px;letter-spacing:.2px;opacity:.9}',
    /* 空态：一条淡淡的小鲸鱼 */
    '.dsh-maid-empty{font-size:12.5px;line-height:1.85}',
    '.dsh-maid-empty::before{content:"\\1F433";display:block;font-size:34px;line-height:1;',
    'opacity:.18;margin-bottom:8px}',

    /* 底部：输入区像一张小卡片，发送键带一点投影 */
    '.dsh-maid-foot{padding:9px 10px 10px}',
    '.dsh-maid-inputwrap{border-radius:13px;padding:3px;box-shadow:0 2px 8px rgba(30,60,120,.07)}',
    '.dsh-maid-inputwrap:focus-within{box-shadow:0 0 0 3px rgba(70,130,240,.14),0 2px 10px rgba(30,60,120,.1)}',
    '.dsh-maid-input{padding:7px 9px}',
    '.dsh-maid-send{border-radius:10px;height:31px;padding:0 14px;letter-spacing:.3px;',
    'box-shadow:0 3px 9px rgba(45,95,200,.28)}',
    '.dsh-maid-send:active{transform:translateY(1px)}',
    '.dsh-maid-mic{border-radius:10px}',
    '.dsh-maid-tools{margin-top:6px}',
    '.dsh-maid-hint{font-size:10.2px;letter-spacing:.1px}',
    '.dsh-maid-memor{padding:7px 12px 6px;background:linear-gradient(180deg,rgba(234,242,255,.9),rgba(240,246,255,0));',
    'border-bottom:1px solid rgba(120,160,220,.14)}',
    '.dsh-maid-memor-text{font-size:11.2px;display:flex;align-items:center;gap:5px}',
    '.dsh-maid-memor-text::before{content:"";width:5px;height:5px;border-radius:50%;flex:0 0 auto;',
    'background:linear-gradient(180deg,#8fb8ff,#4b7fe0);box-shadow:0 0 0 3px rgba(90,140,235,.13)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-memor{background:linear-gradient(180deg,rgba(40,62,104,.92),rgba(28,44,74,0));',
    'border-bottom-color:rgba(120,160,220,.2)}',
    '.dsh-maid-chat[data-theme="night"] .dsh-maid-memor-text::before{background:linear-gradient(180deg,#7fd2ff,#3a8fd6);',
    'box-shadow:0 0 0 3px rgba(90,180,255,.16)}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-memor{background:linear-gradient(180deg,rgba(255,238,245,.92),rgba(255,246,250,0));',
    'border-bottom-color:rgba(230,150,190,.2)}',
    '.dsh-maid-chat[data-theme="sakura"] .dsh-maid-memor-text::before{background:linear-gradient(180deg,#ffb3d1,#e86aa0);',
    'box-shadow:0 0 0 3px rgba(240,140,190,.16)}',
    '.dsh-maid-watch{padding:3px 10px;font-weight:600;transition:background .15s,color .15s}',
    '.dsh-maid-iconbtn{border-radius:8px;font-size:14.5px}',
    '.dsh-maid-slash{border-radius:13px;box-shadow:0 18px 40px rgba(25,55,110,.26)}',
    '.dsh-maid-slash-item{border-radius:9px;padding:7px 9px}',
    '.dsh-maid-pill{bottom:122px}',
  ].join('\n');

  /* ---------------- 录音与识别 ---------------- */
  /* 参数与 dsh-pet 的 src/shared/hear.ts 完全一致：16k 单声道 PCM16 包成 WAV，base64 走 POST /voice/hear */
  var HEAR_SAMPLE_RATE = 16000;
  var BLOCK_SAMPLES = 1024;
  var TAIL_SETTLE_MS = 80;
  var HEAR_TIMEOUT_MS = 40000;
  var MAX_RECORD_MS = 200000;
  var MIN_RECORD_MS = 300;
  var SILENCE_PEAK = 0.002;

  function canRecord() {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof window.AudioContext === 'function';
  }

  function floatToPcm16(samples) {
    var out = new Int16Array(samples.length);
    for (var i = 0; i < samples.length; i++) {
      var v = samples[i] < -1 ? -1 : samples[i] > 1 ? 1 : samples[i];
      out[i] = v < 0 ? v * 32768 : v * 32767;
    }
    return out;
  }

  function peakOf(pcm) {
    var peak = 0;
    for (var i = 0; i < pcm.length; i++) {
      var v = pcm[i] < 0 ? -pcm[i] : pcm[i];
      if (v > peak) peak = v;
    }
    return peak / 32768;
  }

  function encodeWave(pcm, sampleRate) {
    var rate = sampleRate || HEAR_SAMPLE_RATE;
    var dataBytes = pcm.length * 2;
    var bytes = new Uint8Array(44 + dataBytes);
    var view = new DataView(bytes.buffer);
    function ascii(offset, text) {
      for (var i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    }
    ascii(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    ascii(8, 'WAVE');
    ascii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, 'data');
    view.setUint32(40, dataBytes, true);
    for (var k = 0; k < pcm.length; k++) view.setInt16(44 + k * 2, pcm[k], true);
    return bytes;
  }

  function toBase64(bytes) {
    var CHUNK = 8192;
    var binary = '';
    for (var offset = 0; offset < bytes.length; offset += CHUNK) {
      var end = Math.min(offset + CHUNK, bytes.length);
      for (var i = offset; i < end; i++) binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  /** 识别地址由对话地址推导：`.../chat` → `.../voice/hear`。 */
  function hearUrlOf(baseUrl) {
    return String(baseUrl).replace(/\/chat$/, '') + '/voice/hear';
  }

  async function hearAudio(url, audio) {
    try {
      var res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ audio: audio }),
        signal: AbortSignal.timeout(HEAR_TIMEOUT_MS)
      });
      var raw = await res.json().catch(function () { return null; });
      if (!raw || typeof raw !== 'object') return { ok: false, reason: 'network', message: '识别响应不是 JSON' };
      if (raw.ok === true && typeof raw.text === 'string') return { ok: true, text: raw.text };
      return {
        ok: false,
        reason: raw.reason === 'unsupported' || raw.reason === 'bad-request' ? raw.reason : 'generate-error',
        message: typeof raw.message === 'string' ? raw.message : ''
      };
    } catch (e) {
      return { ok: false, reason: 'network', message: e && e.message ? e.message : String(e) };
    }
  }

  async function startRecording() {
    var stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    var ctx = new AudioContext({ sampleRate: HEAR_SAMPLE_RATE });
    var source = ctx.createMediaStreamSource(stream);
    var processor = ctx.createScriptProcessor(BLOCK_SAMPLES, 1, 1);
    var chunks = [];
    var maxSamples = Math.floor(MAX_RECORD_MS / 1000 * HEAR_SAMPLE_RATE);
    var frames = 0;
    var closed = false;
    processor.onaudioprocess = function (event) {
      if (frames >= maxSamples) return;
      var samples = event.inputBuffer.getChannelData(0);
      var room = maxSamples - frames;
      var take = samples.length > room ? samples.subarray(0, room) : samples;
      chunks.push(new Float32Array(take));
      frames += take.length;
    };
    source.connect(processor);
    processor.connect(ctx.destination);
    await ctx.resume();
    var teardown = function () {
      if (closed) return;
      closed = true;
      processor.onaudioprocess = null;
      try { source.disconnect(); processor.disconnect(); } catch (e) { /* ignore */ }
      var tracks = stream.getTracks();
      for (var i = 0; i < tracks.length; i++) tracks[i].stop();
      try { ctx.close(); } catch (e) { /* ignore */ }
    };
    return {
      elapsedMs: function () { return frames / HEAR_SAMPLE_RATE * 1000; },
      stop: async function () {
        await new Promise(function (r) { setTimeout(r, TAIL_SETTLE_MS); });
        teardown();
        if (frames === 0) return null;
        var all = new Float32Array(frames);
        var offset = 0;
        for (var i = 0; i < chunks.length; i++) {
          all.set(chunks[i], offset);
          offset += chunks[i].length;
        }
        var pcm = floatToPcm16(all);
        return { wave: encodeWave(pcm), peak: peakOf(pcm) };
      },
      cancel: teardown
    };
  }

  function ensureCss() {
    if (document.getElementById(CSS_ID)) return;
    var style = document.createElement('style');
    style.id = CSS_ID;
    var base = '';
    if (typeof S.CHAT_CSS === 'string') base = S.CHAT_CSS;
    else if (S.CHAT_CSS && typeof S.CHAT_CSS.join === 'function') base = S.CHAT_CSS.join('\n');
    style.textContent = base + '\n' + CSS;
    document.head.appendChild(style);
  }

  function node(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  /* ---------------- 本地偏好（主题 / 亲密度），失败一律静默降级 ---------------- */
  function readPrefs(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      var value = JSON.parse(raw);
      return value === null || value === undefined ? fallback : value;
    } catch (e) {
      return fallback;
    }
  }

  function writePrefs(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 无痕模式忽略 */ }
  }

  /* ---------------- 名字 ---------------- */
  function cleanName(raw) {
    var s = String(raw == null ? '' : raw).replace(/[\r\n\t]+/g, ' ').trim();
    return s.slice(0, NAME_LIMIT);
  }

  function storedName() {
    var v = readPrefs(NAME_KEY, '');
    return cleanName(typeof v === 'string' ? v : '');
  }

  function saveName(name) {
    var s = cleanName(name);
    writePrefs(NAME_KEY, s);
    return s || DEFAULT_NAME;
  }

  /* 大肥鱼头像：内联 SVG，配色走 CSS 变量，主题/情绪只改变量，不换图 */
  function whaleAvatar() {
    var wrap = document.createElement('span');
    wrap.className = 'dsh-maid-whale';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.innerHTML =
      '<svg viewBox="0 0 44 44" width="100%" height="100%" focusable="false">' +
        '<defs>' +
          '<linearGradient id="dmc-whale-body" x1="0" y1="0" x2=".35" y2="1">' +
            '<stop offset="0" stop-color="var(--dmc-whale-1,#93c3ff)"/>' +
            '<stop offset="1" stop-color="var(--dmc-whale-2,#3f74dd)"/>' +
          '</linearGradient>' +
        '</defs>' +
        /* 尾巴 */
        '<path d="M31 22 40 15.4 37.4 22 40 28.6Z" fill="var(--dmc-whale-2,#3f74dd)"/>' +
        /* 身体 */
        '<ellipse cx="20" cy="23" rx="13" ry="10.4" fill="url(#dmc-whale-body)"/>' +
        /* 高光 */
        '<ellipse cx="16.6" cy="18.2" rx="7.4" ry="4" fill="#ffffff" opacity=".22"/>' +
        /* 白肚皮 */
        '<ellipse cx="20" cy="28.6" rx="9.4" ry="4.4" fill="#eef6ff" opacity=".72"/>' +
        /* 眼睛 + 眼神光 */
        '<circle cx="14.4" cy="21.4" r="1.9" fill="#17233d"/>' +
        '<circle cx="15" cy="20.8" r=".62" fill="#ffffff"/>' +
        /* 笑嘴 */
        '<path d="M17.6 25.3c1.7 1.5 3.7 1.5 5.3 0" stroke="#17233d" stroke-width="1.3" ' +
          'fill="none" stroke-linecap="round"/>' +
        /* 腮红 */
        '<ellipse cx="11" cy="24.4" rx="2.2" ry="1.3" fill="#ff9db8" opacity=".62"/>' +
        /* 喷水 */
        '<path d="M11.2 12.6c.1-2.7 1.5-4.6 3.9-5.5" stroke="#bfe0ff" stroke-width="1.7" ' +
          'fill="none" stroke-linecap="round" opacity=".92"/>' +
        '<circle cx="16.4" cy="6.4" r="1.25" fill="#bfe0ff" opacity=".92"/>' +
      '</svg>';
    return wrap;
  }

  /* ---------------- 记忆（小 JSON：亲密度 / 称呼 / 聊过的话题） ----------------
   * 优先落盘到 Electron userData 下的 dsh-maid-memory.json（走 preload 桥），
   * 拿不到桥（比如别的宿主）就退回 localStorage —— 功能不丢，只是不可移植。 */
  var MEMORY_VERSION = 1;
  var TOPIC_LIMIT = 8;

  function blankMemory() {
    return {
      version: MEMORY_VERSION,
      firstMet: null,
      lastSeen: null,
      callsign: '主人',
      petName: '',
      affinity: 0,
      rounds: 0,
      topics: [],
    };
  }

  function normalizeMemory(raw) {
    var mem = blankMemory();
    if (!raw || typeof raw !== 'object') return mem;
    if (typeof raw.callsign === 'string' && raw.callsign.trim()) mem.callsign = raw.callsign.trim().slice(0, 12);
    if (typeof raw.petName === 'string' && raw.petName.trim()) mem.petName = cleanName(raw.petName);
    if (isFinite(raw.affinity)) mem.affinity = Math.max(0, Math.round(raw.affinity));
    if (isFinite(raw.rounds)) mem.rounds = Math.max(0, Math.round(raw.rounds));
    if (typeof raw.firstMet === 'string') mem.firstMet = raw.firstMet;
    if (typeof raw.lastSeen === 'string') mem.lastSeen = raw.lastSeen;
    if (Array.isArray(raw.topics)) {
      mem.topics = raw.topics
        .filter(function (t) { return t && typeof t.text === 'string' && t.text; })
        .slice(-TOPIC_LIMIT);
    }
    return mem;
  }

  function readMemoryRaw() {
    try {
      if (window.petBridge && typeof window.petBridge.readMemory === 'function') {
        return Promise.resolve(window.petBridge.readMemory()).then(function (text) {
          if (!text) return readPrefs(MEMORY_KEY, null);
          try { return JSON.parse(text); } catch (e) { return readPrefs(MEMORY_KEY, null); }
        }).catch(function () { return readPrefs(MEMORY_KEY, null); });
      }
    } catch (e) { /* fall through */ }
    return Promise.resolve(readPrefs(MEMORY_KEY, null));
  }

  function writeMemoryRaw(mem) {
    var text = JSON.stringify(mem, null, 2);
    writePrefs(MEMORY_KEY, mem);
    try {
      if (window.petBridge && typeof window.petBridge.writeMemory === 'function') {
        var ret = window.petBridge.writeMemory(text);
        if (ret && typeof ret.catch === 'function') ret.catch(function () {});
      }
    } catch (e) { /* 桥不可用就只留 localStorage */ }
  }

  /* 情绪判定：给每条关键词打分，取最高分；都命中不了就 calm */
  function detectMood(text) {
    var s = String(text || '');
    if (!s) return 'calm';
    var best = 'calm';
    var bestScore = 0;
    for (var i = 0; i < MOOD_RULES.length; i++) {
      var rule = MOOD_RULES[i];
      var score = 0;
      for (var k = 0; k < rule.words.length; k++) {
        if (s.indexOf(rule.words[k]) >= 0) score += 1;
      }
      if (score > bestScore) { bestScore = score; best = rule.mood; }
    }
    return bestScore > 0 ? best : 'calm';
  }

  function mountChatPanel(opts) {
    ensureCss();
    opts = opts || {};
    var petId = String(opts.petId || 'main');
    var surface = String(opts.surface || 'desktop');
    var baseUrl = String(opts.baseUrl || '');
    var query = '?pet=' + encodeURIComponent(petId) + '&surface=' + encodeURIComponent(surface);
    var chatUrl = baseUrl + query;
    var hearUrl = typeof opts.hearUrl === 'string' && opts.hearUrl ? opts.hearUrl : hearUrlOf(baseUrl);

    var closed = false;
    var sending = false;
    var loading = false;
    var attachment = null;
    var items = [];
    var controller = null;
    var lastFailed = null;
    var speakOn = false;
    var theme = readPrefs(THEME_KEY, 'light');
    if (THEMES.indexOf(theme) < 0) theme = 'light';
    var affinity = Number(readPrefs(AFFINITY_KEY, 0));
    if (!isFinite(affinity) || affinity < 0) affinity = 0;
    var mood = 'calm';
    var slashOpen = false;
    var slashSel = 0;
    var slashPool = [];
    var petName = storedName() || DEFAULT_NAME;

  var HINT_TEXT = 'Enter 发送 · Shift+Enter 换行 · / 快捷词';

    /* ---------------- DOM ---------------- */
    var root = node('div', 'dsh-pet-chat dsh-maid-chat');
    root.id = 'dsh-maid-chat-root';

    var head = node('div', 'dsh-maid-head');
    var dot = node('div', 'dsh-maid-dot');
    dot.appendChild(whaleAvatar());
    var titleBox = node('div', 'dsh-maid-titlebox');
    var titleEl = node('div', 'dsh-maid-title', petName);
    var subEl = node('div', 'dsh-maid-sub', SUBTITLE);
    titleBox.appendChild(titleEl);
    titleBox.appendChild(subEl);
    var clearBtn = node('button', 'dsh-maid-iconbtn', '🧹');
    clearBtn.type = 'button';
    clearBtn.title = '清空对话记忆';
    var speakBtn = node('button', 'dsh-maid-iconbtn', '🔊');
    speakBtn.type = 'button';
    speakBtn.title = '朗读她的回复（开/关）';
    var themeBtn = node('button', 'dsh-maid-iconbtn', '🎨');
    themeBtn.type = 'button';
    themeBtn.title = '换主题（浅蓝 / 夜色 / 樱粉）';
    var lookBtn = node('button', 'dsh-maid-iconbtn', '👁');
    lookBtn.type = 'button';
    lookBtn.title = '让她看一眼你的屏幕（截图后直接问）';
    var exportBtn = node('button', 'dsh-maid-iconbtn', '💾');
    exportBtn.type = 'button';
    exportBtn.title = '把整段对话导出成 Markdown 复制走';
    var closeBtn = node('button', 'dsh-maid-iconbtn', '×');
    closeBtn.type = 'button';
    closeBtn.title = '关闭（Esc）';
    head.appendChild(dot);
    head.appendChild(titleBox);
    head.appendChild(speakBtn);
    head.appendChild(lookBtn);
    head.appendChild(themeBtn);
    head.appendChild(exportBtn);
    head.appendChild(clearBtn);
    head.appendChild(closeBtn);

    /* 记忆条：这一行是「她记得你」的唯一可见证据，点一下展开她记住的话题 */
    var memorBar = node('div', 'dsh-maid-memor');
    memorBar.title = '她对你的记忆（存在本机 dsh-maid-memory.json）';
    var memorText = node('div', 'dsh-maid-memor-text', '');
    var memorMore = node('div', 'dsh-maid-memor-more', '');
    memorBar.appendChild(memorText);
    memorBar.appendChild(memorMore);

    var list = node('div', 'dsh-maid-list');

    var foot = node('div', 'dsh-maid-foot');
    var attachBar = node('div', 'dsh-maid-attach');
    var thumb = node('img', 'dsh-maid-thumb');
    var attachX = node('button', 'dsh-maid-attach-x', '移除图片');
    attachX.type = 'button';
    attachBar.appendChild(thumb);
    attachBar.appendChild(attachX);

    var inputWrap = node('div', 'dsh-maid-inputwrap');
    var micBtn = node('button', 'dsh-maid-mic', '🎤');
    micBtn.type = 'button';
    micBtn.title = '按住说话（不松手就一直录）';
    var input = node('textarea', 'dsh-maid-input');
    input.placeholder = '和' + petName + '说点什么…';
    input.rows = 1;
    var sendBtn = node('button', 'dsh-maid-send', '发送');
    sendBtn.type = 'button';
    inputWrap.appendChild(micBtn);
    inputWrap.appendChild(input);
    inputWrap.appendChild(sendBtn);

    var tools = node('div', 'dsh-maid-tools');
    var errEl = node('div', 'dsh-maid-err');
    var retryBtn = node('button', 'dsh-maid-retry', '重试这条');
    retryBtn.type = 'button';
    var watchChip = node('button', 'dsh-maid-watch', '盯屏');
    watchChip.type = 'button';
    var zoomChip = node('button', 'dsh-maid-watch', '放大');
    zoomChip.type = 'button';
    zoomChip.title = '只看屏幕中间那一块（字会清楚很多）';
    var posChip = node('button', 'dsh-maid-watch', '位置');
    posChip.type = 'button';
    posChip.title = '让她去哪：九宫格点一下她就走过去（按 / 也能调出来）';
    /* 工具行保持干净：位置入口收进「/」快捷词里，功能一点没少，只是不占地方 */
    posChip.setAttribute('data-hidden', '1');
    posChip.setAttribute('aria-hidden', 'true');
    posChip.tabIndex = -1;
    var hintEl = node('div', 'dsh-maid-hint', HINT_TEXT);
    tools.appendChild(retryBtn);
    tools.appendChild(watchChip);
    tools.appendChild(zoomChip);
    tools.appendChild(posChip);
    tools.appendChild(hintEl);

    foot.appendChild(attachBar);
    foot.appendChild(inputWrap);
    foot.appendChild(tools);

    var pill = node('button', 'dsh-maid-pill', '↓ 最新');
    pill.type = 'button';

    /* 斜杠快捷指令浮层：贴在输入框上方 */
    var slashBox = node('div', 'dsh-maid-slash');
    foot.appendChild(slashBox);

    /* 位置浮层：九宫格，点哪块她去哪块 —— 不用背措辞，也不用限定在四个角 */
    var POS_ITEMS = [
      { kind: 'tl', label: '左上' },
      { kind: 'tc', label: '上中' },
      { kind: 'tr', label: '右上' },
      { kind: 'ml', label: '左中' },
      { kind: 'mc', label: '正中' },
      { kind: 'mr', label: '右中' },
      { kind: 'bl', label: '左下' },
      { kind: 'bc', label: '下中' },
      { kind: 'br', label: '右下' },
      { kind: 'home', label: '回家', wide: true }
    ];
    var posBox = node('div', 'dsh-maid-slash dsh-maid-pos');
    for (var pi = 0; pi < POS_ITEMS.length; pi += 1) {
      (function (item) {
        var btn = node('button', 'dsh-maid-slash-item');
        btn.type = 'button';
        btn.textContent = item.label;
        if (item.wide) btn.setAttribute('data-wide', '1');
        btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
        btn.addEventListener('click', function () {
          closePos();
          applyAct(item.kind);
        });
        posBox.appendChild(btn);
      })(POS_ITEMS[pi]);
    }
    foot.appendChild(posBox);

    /* 取景选择浮层：点「放大」时弹出，选哪块就发哪块 */
    var pickBox = node('div', 'dsh-maid-slash dsh-maid-pick');
    for (var ri = 0; ri < REGIONS.length; ri += 1) {
      (function (region) {
        var btn = node('button', 'dsh-maid-slash-item');
        btn.type = 'button';
        btn.setAttribute('data-region', region.id);
        btn.appendChild(node('span', 'dsh-maid-slash-text', region.label + '一块'));
        btn.appendChild(node('span', 'dsh-maid-slash-key', region.id === 'center' ? '原像素' : '1/4'));
        btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
        btn.addEventListener('click', function () {
          closePick();
          void zoomLook(region.id);
        });
        pickBox.appendChild(btn);
      })(REGIONS[ri]);
    }
    foot.appendChild(pickBox);

    root.appendChild(head);
    root.appendChild(memorBar);
    root.appendChild(list);
    root.appendChild(foot);
    root.appendChild(pill);
    root.appendChild(errEl);
    document.body.appendChild(root);

    /* ---------------- 布局 ---------------- */
    function place() {
      if (closed) return;
      var anchor = typeof opts.getAnchor === 'function' ? opts.getAnchor() : null;
      if (!anchor || !isFinite(anchor.x) || !isFinite(anchor.y)) anchor = { x: 8, y: 8 };
      var w = root.offsetWidth || PANEL_W;
      var h = root.offsetHeight || PANEL_H;
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      var c = typeof opts.clamp === 'function' ? opts.clamp() : null;
      var bx = 4, by = 4, bw = vw - 8, bh = vh - 8;
      if (c && [c.x, c.y, c.w, c.h].every(function (v) { return Number.isFinite(v); })) {
        bx = Math.max(0, c.x) + 4;
        by = Math.max(0, c.y) + 4;
        bw = Math.min(vw, c.x + c.w) - bx;
        bh = Math.min(vh, c.y + c.h) - by;
        if (bw < 120 || bh < 160) { bx = 4; by = 4; bw = vw - 8; bh = vh - 8; }
      }
      var x = Math.max(bx, Math.min(anchor.x, bx + bw - w));
      var y = Math.max(by, Math.min(anchor.y, by + bh - h));
      root.style.left = x + 'px';
      root.style.top = y + 'px';
      root.style.width = Math.min(PANEL_W, bw) + 'px';
      root.style.height = Math.min(PANEL_H, bh) + 'px';
      if (typeof opts.onPlace === 'function') {
        try { opts.onPlace(); } catch (e) { console.warn('[dsh-maid-chat] onPlace 失败', e); }
      }
    }

    /* ---------------- 渲染 ---------------- */
    function atBottom() {
      return list.scrollHeight - list.scrollTop - list.clientHeight < 48;
    }

    function scrollToBottom() {
      list.scrollTop = list.scrollHeight;
    }

    function timeLabel(ts) {
      if (ts === undefined || ts === null || ts === '') return '';
      var ms = typeof ts === 'number' ? (ts < 1e12 ? ts * 1000 : ts) : Date.parse(String(ts));
      if (!isFinite(ms)) return '';
      var d = new Date(ms);
      var h = String(d.getHours());
      var mm = String(d.getMinutes());
      return (h.length < 2 ? '0' + h : h) + ':' + (mm.length < 2 ? '0' + mm : mm);
    }

    function updatePill() {
      var far = list.scrollHeight - list.scrollTop - list.clientHeight > 90;
      if (far) pill.setAttribute('data-on', '1');
      else pill.removeAttribute('data-on');
    }

    /* ---------------- 情绪 / 亲密度 ---------------- */
    function levelOf(points) {
      return Math.min(10, Math.floor(points / 5) + 1);
    }

    function lastAssistantText() {
      for (var i = items.length - 1; i >= 0; i--) {
        if (items[i].role === 'assistant' && items[i].content) return items[i].content;
      }
      return '';
    }

    function updateMood() {
      mood = detectMood(lastAssistantText());
      if (mood === 'calm') dot.removeAttribute('data-mood');
      else dot.setAttribute('data-mood', mood);
      var lv = levelOf(affinity);
      var head = SUBTITLE ? SUBTITLE + ' · ' : '';
      subEl.textContent = head + 'Lv.' + lv + ' ' + (MOOD_LABEL[mood] || '');
    }

    function bumpAffinity() {
      var before = levelOf(affinity);
      affinity += 1;
      writePrefs(AFFINITY_KEY, affinity);
      mem.affinity = affinity;
      mem.rounds = (mem.rounds || 0) + 1;
      scheduleMemorySave();
      paintMemory();
      var after = levelOf(affinity);
      if (after > before) flash('亲密度升到 Lv.' + after + ' 了～');
    }

    /* ---------------- 记忆 ---------------- */
    var mem = blankMemory();
    var memReady = false;
    var memTimer = null;
    var memMoreOpen = false;
    var greeted = false;
    var sessionStart = Date.now();

    function scheduleMemorySave() {
      mem.lastSeen = new Date().toISOString();
      if (!mem.firstMet) mem.firstMet = mem.lastSeen;
      if (memTimer) clearTimeout(memTimer);
      memTimer = setTimeout(function () {
        memTimer = null;
        writeMemoryRaw(mem);
      }, 700);
    }

    function timeAgo(iso) {
      var t = Date.parse(iso);
      if (!isFinite(t)) return '';
      var diff = Date.now() - t;
      if (diff < 60000) return '刚刚';
      if (diff < 3600000) return Math.round(diff / 60000) + ' 分钟前';
      if (diff < 86400000) return Math.round(diff / 3600000) + ' 小时前';
      return Math.round(diff / 86400000) + ' 天前';
    }

    function paintMemory() {
      var bits = [];
      if (mem.rounds > 0) bits.push('聊过 ' + mem.rounds + ' 句');
      if (mem.topics.length > 0) bits.push('记得 ' + mem.topics.length + ' 个话题');
      var ago = timeAgo(mem.lastSeen);
      var line = bits.join(' · ');
      if (ago && ago !== '刚刚') line += (line ? ' · ' : '') + '上次 ' + ago;
      /* 没有可说的就不占地方：这一条只在“她真的记得点什么”时出现 */
      memorBar.style.display = line ? '' : 'none';
      memorText.textContent = line;
      if (memMoreOpen) {
        memorMore.textContent = mem.topics.length
          ? mem.topics.map(function (t) { return '· ' + t.text; }).join('\n')
          : '还没记住什么，多聊几句就有了。';
      } else {
        memorMore.textContent = '';
      }
      memorBar.setAttribute('data-open', memMoreOpen ? '1' : '0');
    }

    /* ---------------- 名字（双击标题就能改） ---------------- */
    function paintName() {
      if (titleEl.getAttribute('contenteditable') !== 'true') titleEl.textContent = petName;
      titleEl.title = '双击改名（现在是「' + petName + '」）';
      root.setAttribute('data-name', petName);
      input.placeholder = '和' + petName + '说点什么…';
      exportBtn.title = '把整段对话导出成 Markdown 复制走（署名用「' + petName + '」）';
      clearBtn.title = '清空对话记忆（' + petName + ' 会忘掉这段）';
    }

    function applyName(next, persist) {
      var s = cleanName(next);
      if (!s) return false;
      if (s === petName) { paintName(); return true; }
      petName = s;
      if (persist !== false) saveName(s);
      mem.petName = s;
      scheduleMemorySave();
      paintName();
      render();
      return true;
    }

    function beginRename() {
      if (titleEl.getAttribute('contenteditable') === 'true') return;
      titleEl.setAttribute('contenteditable', 'true');
      titleEl.classList.add('is-editing');
      try {
        titleEl.focus();
        var sel = window.getSelection();
        var range = document.createRange();
        range.selectNodeContents(titleEl);
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (e) { /* 选区失败也能继续手打 */ }
    }

    function endRename(commit) {
      if (titleEl.getAttribute('contenteditable') !== 'true') return;
      var typed = titleEl.textContent || '';
      titleEl.removeAttribute('contenteditable');
      titleEl.classList.remove('is-editing');
      var want = cleanName(typed);
      if (commit && want && want !== petName) {
        applyName(want, true);
        flash('名字改成「' + petName + '」了');
      } else {
        paintName();
      }
    }

    /* 称呼：用户自己说的「叫我 X / 以后叫我 X」，认到就改口 */
    function detectCallsign(text) {
      var m = /(?:以后)?(?:叫我|喊我|称呼我)([^\s，,。.!！?？]{1,8})/.exec(String(text || ''));
      if (!m) return;
      var name = m[1].replace(/[的了呢吧啊哦]/g, '');
      if (!name) return;
      if (name !== mem.callsign) {
        mem.callsign = name;
        scheduleMemorySave();
        flash('记住啦，以后叫你「' + name + '」');
      }
    }

    /* 话题：取用户这句话里最像「在聊什么」的一段，去掉寒暄后留 24 字 */
    var TOPIC_SKIP_PREFIX = ['看看我屏幕', '这是我屏幕', '屏幕变了', '看一眼我屏幕', '（'];
    function isQuickWord(s) {
      for (var i = 0; i < QUICK.length; i += 1) {
        if (QUICK[i].text === s) return true;
      }
      return false;
    }

    function detectTopic(text) {
      var s = String(text || '').replace(/\s+/g, ' ').trim();
      if (s.length < 5) return;
      if (isQuickWord(s)) return;
      for (var p = 0; p < TOPIC_SKIP_PREFIX.length; p += 1) {
        if (s.indexOf(TOPIC_SKIP_PREFIX[p]) === 0) return;
      }
      if (/^(在吗|你好|嗨|hi|hello|嗯+|哦+|好+|早|晚安|谢谢)[~!！。.，, ]*$/i.test(s)) return;
      if (s.charAt(0) === '/') return;
      var topic = s.slice(0, 24);
      for (var i = 0; i < mem.topics.length; i++) {
        if (mem.topics[i].text === topic) return;
      }
      mem.topics.push({ text: topic, at: new Date().toISOString() });
      while (mem.topics.length > TOPIC_LIMIT) mem.topics.shift();
      scheduleMemorySave();
    }

    /* 本次会话第一句话里悄悄带上记忆，让她真的「想起你」 */
    function memoryContext() {
      if (greeted) return '';
      var bits = [];
      if (mem.topics.length > 0) {
        bits.push('之前聊过：' + mem.topics.slice(-3).map(function (t) { return t.text; }).join('；'));
      }
      if (mem.callsign) bits.push('你平时叫我「' + mem.callsign + '」');
      if (mem.affinity > 0) bits.push('我们已经聊了 ' + mem.rounds + ' 句');
      if (bits.length === 0) return '';
      greeted = true;
      return '（' + bits.join('；') + '。）\n';
    }

    /* ---------------- 主题 ---------------- */
    function applyTheme() {
      if (theme === 'light') root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', theme);
      themeBtn.title = '换主题（当前：' + (THEME_LABEL[theme] || theme) + '）';
    }

    function cycleTheme() {
      var at = THEMES.indexOf(theme);
      theme = THEMES[(at + 1) % THEMES.length];
      writePrefs(THEME_KEY, theme);
      applyTheme();
      flash('主题换成「' + (THEME_LABEL[theme] || theme) + '」');
    }

    /* ---------------- 导出 Markdown ---------------- */
    function buildMarkdown() {
      var lines = ['# 与' + petName + '的对话', '', '> 导出于 ' + new Date().toLocaleString(), ''];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it || !it.content) continue;
        var who = it.role === 'user' ? '我' : petName;
        var when = timeLabel(it.ts);
        lines.push('**' + who + '**' + (when ? '（' + when + '）' : '') + '：' + it.content);
        lines.push('');
      }
      return lines.join('\n');
    }

    function exportChat() {
      if (items.length === 0) { flash('还没有内容可以导出'); return; }
      copyText(buildMarkdown());
      flash('已复制 Markdown（' + items.length + ' 条）');
    }

    /* ---------------- 斜杠快捷指令 ---------------- */
    function paintSlash() {
      slashBox.textContent = '';
      for (var i = 0; i < slashPool.length; i++) {
        var item = slashPool[i];
        var btn = node('button', 'dsh-maid-slash-item');
        btn.type = 'button';
        if (i === slashSel) btn.setAttribute('data-sel', '1');
        btn.appendChild(node('span', '', item.emoji));
        btn.appendChild(node('span', 'dsh-maid-slash-text', item.text || ('打开' + item.key)));
        btn.appendChild(node('span', 'dsh-maid-slash-key', '/' + item.key));
        (function (captured) {
          btn.addEventListener('mousedown', function (e) {
            e.preventDefault();
            runQuick(captured);
          });
        })(item);
        slashBox.appendChild(btn);
      }
      if (slashOpen) slashBox.setAttribute('data-on', '1');
      else slashBox.removeAttribute('data-on');
      if (slashOpen) closePos();
    }

    function closeSlash() {
      if (!slashOpen) return;
      slashOpen = false;
      slashBox.removeAttribute('data-on');
    }

    var pickOpen = false;
    function openPick() {
      closePos();
      pickOpen = true;
      hideTip(); /* 取景条和提示条抢同一块地方，先让位 */
      pickBox.setAttribute('data-on', '1');
      zoomChip.setAttribute('data-on', '1');
    }
    function closePick() {
      if (!pickOpen) return;
      pickOpen = false;
      pickBox.removeAttribute('data-on');
      zoomChip.removeAttribute('data-on');
    }

    var posOpen = false;
    function openPos() {
      closeSlash();
      closePick();
      posOpen = true;
      hideTip();
      posBox.setAttribute('data-on', '1');
      posChip.setAttribute('data-on', '1');
    }
    function closePos() {
      if (!posOpen) return;
      posOpen = false;
      posBox.removeAttribute('data-on');
      posChip.removeAttribute('data-on');
    }
    function togglePos() {
      if (posOpen) closePos();
      else openPos();
    }

    function syncSlash() {
      var value = input.value;
      if (value.charAt(0) !== '/') { closeSlash(); return; }
      hideTip(); /* 快捷词浮层出现时，提示条让位 */
      var q = value.slice(1).trim().toLowerCase();
      var hit = [];
      for (var i = 0; i < QUICK.length; i++) {
        var it = QUICK[i];
        var hay = (it.key + ' ' + it.text).toLowerCase();
        if (!q || hay.indexOf(q) >= 0) hit.push(it);
      }
      if (hit.length === 0) { closeSlash(); return; }
      var keep = slashPool[slashSel];
      slashPool = hit;
      slashSel = 0;
      if (keep) {
        var again = hit.indexOf(keep);
        if (again >= 0) slashSel = again;
      }
      slashOpen = true;
      paintSlash();
    }

    function moveSlash(delta) {
      if (!slashOpen || slashPool.length === 0) return;
      slashSel = (slashSel + delta + slashPool.length) % slashPool.length;
      paintSlash();
    }

    function runQuick(item) {
      if (!item) return;
      closeSlash();
      /* 特殊项：不发送文字，直接开对应的浮层（位置九宫格） */
      if (item.special === 'pos') {
        input.value = ''; /* 把打进来的那个「/」擦掉，不然它会一直躺在输入框里 */
        autosize();
        openPos();
        return;
      }
      input.value = item.text;
      autosize();
      void send();
    }

    /* 让她真的走过去，并让对话窗跟着她走：
       窗是开窗那一刻按宠物位置摆的，她走了窗不跟，看起来就像「人走了框还杵在原地」。 */
    function followFor(ms) {
      var t0 = Date.now();
      (function tick() {
        if (closed) return;
        place();
        if (Date.now() - t0 < ms) setTimeout(tick, 60);
      })();
    }
    function applyAct(kind) {
      /* 先在渲染端走过去（播走路素材 + 自己插值窗口），**到位之后**再把位置同步给宿主，
         这样宿主回的那条位移指令落地时她已经在那儿了，不会两套驱动互相拉。
         本地走不动（拿不到 sprite / 尺寸）时才直接委托宿主。 */
      var corner = posOf(kind);
      var syncHost = function (fallback) {
        if (!corner) return;
        hostMove(corner.x, corner.y, petIdOf(), opts.surface || 'desktop').then(function (res) {
          dbg('hostMove result ok=' + res.ok + ' msg=' + (res.message || ''));
          if (closed) return;
          if (fallback && !res.ok) flash('走不过去：' + (res.message || '宿主和本地都没成功'));
        });
      };
      if (kind === 'home') {
        var hug = petGoHome(currentSprite());
        dbg('applyAct kind=home local=' + hug);
        if (hug) followFor(1300);
        return;
      }
      var local = walkPetTo(kind, currentSprite(), function () {
        dbg('walk arrived kind=' + kind + ' pos=' + Math.round(currentSprite().pos.x) + ',' + Math.round(currentSprite().pos.y));
        followFor(300);
        syncHost(false);
      });
      dbg('applyAct kind=' + kind + ' local=' + local + ' ' + spriteInfo());
      if (local) { followFor(5000); return; }
      syncHost(true);
    }
    function petIdOf() {
      var sprite = currentSprite();
      return (sprite && sprite.pet && sprite.pet.id) || opts.petId || 'main';
    }

    /* ---------------- 看屏幕 / 盯屏 ----------------
       抓屏走 dsh-pet 自己的 preload 桥 petBridge.captureScreen()（主进程 desktopCapturer 一次性读取），
       不建流、不留存；抓到的图当普通附件塞进 /chat，走的是她本来就能看图的通道。 */
    var WATCH_TICK_MS = 6000;
    var WATCH_MIN_GAP_MS = 15000;
    var WATCH_DIFF = 0.06;
    var WATCH_MAX_SENDS = 20;
    var watching = false;
    var watchTimer = 0;
    var lastSignature = null;
    var lastWatchAt = 0;
    var watchSends = 0;
    var watchBusy = false;

    function bridgeCapture() {
      var bridge = window.petBridge;
      if (!bridge || typeof bridge.captureScreen !== 'function') return Promise.resolve(null);
      try {
        return Promise.resolve(bridge.captureScreen()).catch(function () { return null; });
      } catch (e) {
        return Promise.resolve(null);
      }
    }

    function loadImage(src) {
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () { resolve(img); };
        img.onerror = function () { resolve(null); };
        img.src = src;
      });
    }

    /* 64x36 灰度指纹：比“有没有变”用，不比内容 */
    function signatureOf(img) {
      try {
        var c = document.createElement('canvas');
        c.width = 64;
        c.height = 36;
        var g = c.getContext('2d');
        g.drawImage(img, 0, 0, 64, 36);
        var d = g.getImageData(0, 0, 64, 36).data;
        var arr = new Float32Array(64 * 36);
        for (var i = 0, j = 0; i < d.length; i += 4, j++) {
          arr[j] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
        }
        return arr;
      } catch (e) {
        return null;
      }
    }

    function diffOf(a, b) {
      if (!a || !b || a.length !== b.length) return 1;
      var sum = 0;
      for (var i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
      return sum / a.length;
    }

    async function grabScreen() {
      var shot = await bridgeCapture();
      if (!shot || typeof shot.data !== 'string' || shot.data === '') return null;
      var mediaType = shot.mediaType || 'image/jpeg';
      var url = 'data:' + mediaType + ';base64,' + shot.data;
      var img = await loadImage(url);
      return { url: url, mediaType: mediaType, data: shot.data, img: img };
    }

    function useShot(got) {
      setAttachment({ mediaType: got.mediaType, data: got.data, previewUrl: got.url });
    }

    async function takeLook() {
      if (closed || sending) return;
      flash('正在抓屏…');
      var got = await grabScreen();
      if (closed) return;
      if (!got) { flash('抓不到屏幕画面（系统可能拒绝了录屏）'); return; }
      useShot(got);
      if (!input.value.trim()) {
        input.value = '看看我屏幕上现在是什么，跟我说一句。';
        autosize();
      }
      await send();
    }

    /* 整屏压到 2048 长边后小字会糊：只裁一块原像素发过去，等于给她一个放大镜 */
    function cropRect(got, fx, fy, fw, fh) {
      return new Promise(function (resolve) {
        try {
          var img = got.img;
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (!w || !h) { resolve(null); return; }
          var cw = Math.max(1, Math.min(w, Math.round(w * fw)));
          var ch = Math.max(1, Math.min(h, Math.round(h * fh)));
          var sx = Math.max(0, Math.min(w - cw, Math.round(w * fx)));
          var sy = Math.max(0, Math.min(h - ch, Math.round(h * fy)));
          var c = document.createElement('canvas');
          c.width = cw;
          c.height = ch;
          c.getContext('2d').drawImage(img, sx, sy, cw, ch, 0, 0, cw, ch);
          var url = c.toDataURL('image/jpeg', 0.92);
          resolve({ url: url, mediaType: 'image/jpeg', data: url.split(',')[1] });
        } catch (e) {
          resolve(null);
        }
      });
    }

    async function zoomLook(regionId) {
      if (closed || sending) return;
      var region = null;
      for (var i = 0; i < REGIONS.length; i += 1) {
        if (REGIONS[i].id === regionId) region = REGIONS[i];
      }
      if (!region) region = REGIONS[0];
      flash('正在抓取' + region.hint + '…');
      var got = await grabScreen();
      if (closed) return;
      if (!got) { flash('抓不到屏幕画面（系统可能拒绝了录屏）'); return; }
      var cropped = await cropRect(got, region.fx, region.fy, region.fw, region.fh);
      if (!cropped) { flash('裁剪失败，改用整屏'); await takeLook(); return; }
      setAttachment(cropped);
      if (!input.value.trim()) {
        input.value = '这是我屏幕' + region.hint + '放大的一块，帮我看看上面写了什么、在讲什么。';
        autosize();
      }
      await send();
    }

    function paintWatch() {
      watchChip.setAttribute('data-on', watching ? '1' : '0');
      watchChip.textContent = watching ? '盯屏中' : '盯屏';
      watchChip.title = watching
        ? '每 6 秒看一次屏幕，画面明显变化时才开口（再点关闭）'
        : '让她盯着屏幕：画面明显变化时她主动说一句';
      hintEl.textContent = watching ? '盯屏中 · 已提醒 ' + watchSends + ' 次' : HINT_TEXT;
    }

    function stopWatch() {
      watching = false;
      if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
      paintWatch();
    }

    async function watchTick() {
      if (!watching || closed || sending || loading || watchBusy) return;
      if (Date.now() - lastWatchAt < WATCH_MIN_GAP_MS) return;
      if (watchSends >= WATCH_MAX_SENDS) {
        stopWatch();
        flash('盯屏已停：这轮已经提醒 ' + WATCH_MAX_SENDS + ' 次，再点一次继续');
        return;
      }
      watchBusy = true;
      try {
        var got = await grabScreen();
        if (closed) return;
        if (!got) { stopWatch(); flash('盯屏已停：抓不到屏幕'); return; }
        var sig = signatureOf(got.img);
        if (!sig) { stopWatch(); flash('盯屏已停：屏幕指纹算不出来'); return; }
        var delta = lastSignature ? diffOf(lastSignature, sig) : 0;
        var first = !lastSignature;
        lastSignature = sig;
        if (first) return;
        if (delta <= WATCH_DIFF) return;
        if (input.value.trim() || sending) return;
        lastWatchAt = Date.now();
        watchSends += 1;
        useShot(got);
        input.value = '屏幕变了，你看到什么了？';
        autosize();
        await send();
        paintWatch();
      } finally {
        watchBusy = false;
      }
    }

    function toggleWatch() {
      if (watching) { stopWatch(); flash('盯屏已关'); return; }
      watching = true;
      lastSignature = null;
      lastWatchAt = 0;
      watchSends = 0;
      paintWatch();
      flash('开始盯屏：画面明显变化时她会主动开口');
      void watchTick();
      watchTimer = setInterval(function () { void watchTick(); }, WATCH_TICK_MS);
    }

    function rowOf(item, pending) {
      var row = node('div', 'dsh-maid-row ' + (item.role === 'user' ? 'user' : 'assistant') + (pending ? ' pending' : ''));
      var who = item.role === 'user' ? '我' : petName;
      var when = timeLabel(item.ts);
      row.appendChild(node('div', 'dsh-maid-who', when ? who + ' · ' + when : who));
      var msg = node('div', 'dsh-maid-msg', item.content);
      msg.title = '点击复制这条';
      if (pending && item.content === '') msg.textContent = '正在想…';
      row.appendChild(msg);
      if (item.image) {
        var im = node('img', 'dsh-maid-thumb');
        im.src = item.image;
        im.style.marginTop = '4px';
        msg.appendChild(im);
      }
      return row;
    }

    function render() {
      var stick = atBottom() || items.length <= 2;
      list.textContent = '';
      if (items.length === 0) {
        var empty = node('div', 'dsh-maid-empty');
        empty.textContent = loading ? '正在读取对话记录…' : '还没有聊过天。说点什么吧～';
        list.appendChild(empty);
      } else {
        for (var i = 0; i < items.length; i++) list.appendChild(rowOf(items[i], false));
      }
      if (stick) scrollToBottom();
      updatePill();
      updateMood();
    }

    function setBusy(flag) {
      sending = flag;
      clearBtn.disabled = flag;
      sendBtn.textContent = flag ? '停止' : '发送';
      if (flag) sendBtn.classList.add('stop');
      else sendBtn.classList.remove('stop');
      paintMic();
    }

    /* 提示条：浮在输入区上方的小胶囊，不参与布局，所以再长也不会把面板撑高 */
    var TIP_ERR = /失败|异常|出错|抓不到|打不开|没有可用|没听到|没录到|没听清|无法|拒绝|停了|停：/;
    var TIP_OK = /已复制|已开启|已关闭|已清空|改成|记住|升到|换成|开始盯屏/;
    var flashTimer = null;

    function hideTip() {
      if (flashTimer) { clearTimeout(flashTimer); flashTimer = null; }
      errEl.removeAttribute('data-on');
      errEl.textContent = '';
    }

    function flash(text, kind) {
      var s = String(text || '');
      if (!s) { hideTip(); return; }
      var k = kind || (TIP_ERR.test(s) ? 'err' : (TIP_OK.test(s) ? 'ok' : 'info'));
      errEl.textContent = s;
      errEl.setAttribute('data-kind', k);
      errEl.removeAttribute('data-on');
      void errEl.offsetWidth; /* 重启动画 */
      errEl.setAttribute('data-on', '1');
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(function () {
        flashTimer = null;
        if (errEl.textContent === s) hideTip();
      }, k === 'err' ? 8000 : 3200);
    }
    errEl.addEventListener('click', hideTip);

    /* ---------------- 图片 ---------------- */
    function setAttachment(next) {
      attachment = next || null;
      if (attachment) {
        thumb.src = attachment.previewUrl || ('data:' + attachment.mediaType + ';base64,' + attachment.data);
        attachBar.setAttribute('data-on', '1');
        root.setAttribute('data-attach', '1');
      } else {
        thumb.removeAttribute('src');
        attachBar.setAttribute('data-on', '0');
        root.removeAttribute('data-attach');
      }
      place();
    }

    function setEncoded(enc) {
      if (!enc || typeof enc.data !== 'string') return;
      setAttachment({
        mediaType: enc.mediaType || 'image/jpeg',
        data: enc.data,
        previewUrl: enc.previewUrl
      });
    }

    function setImageFile(file) {
      if (!file) return Promise.resolve();
      return new Promise(function (resolve) {
        var reader = new FileReader();
        reader.onload = function () {
          var url = String(reader.result || '');
          var comma = url.indexOf(',');
          if (comma < 0) { flash('图片读取失败'); resolve(); return; }
          var mediaType = (url.slice(5, comma) || 'image/png').replace(/;.*$/, '');
          setAttachment({ mediaType: mediaType, data: url.slice(comma + 1), previewUrl: url });
          resolve();
        };
        reader.onerror = function () { flash('图片读取失败'); resolve(); };
        reader.readAsDataURL(file);
      });
    }

    attachX.addEventListener('click', function () { setAttachment(null); });

    /* ---------------- 麦克风 ---------------- */
    var hearState = 'idle';
    var recorder = null;
    var hearTimer = 0;
    var releasedEarly = false;

    function paintMic() {
      if (hearState === 'starting' || hearState === 'recording') micBtn.setAttribute('data-hear', 'recording');
      else micBtn.removeAttribute('data-hear');
      micBtn.disabled = hearState === 'transcribing';
      micBtn.title = hearState === 'recording'
        ? '松开结束'
        : hearState === 'transcribing'
          ? '识别中…'
          : '按住说话（也可以按住 M）';
    }

    function describeHearFailure(outcome) {
      if (outcome.reason === 'unsupported') return '这个宿主没开语音识别';
      if (outcome.reason === 'bad-request') return '音频没通过宿主校验';
      if (outcome.reason === 'network') return '识别请求失败：' + (outcome.message || '网络错误');
      return '识别失败：' + (outcome.message || '未知原因');
    }

    /** 把识别结果接在光标处（替换当前选区），并把焦点交回输入框。 */
    function insertText(text) {
      var from = input.selectionStart === null || input.selectionStart === undefined ? input.value.length : input.selectionStart;
      var to = input.selectionEnd === null || input.selectionEnd === undefined ? from : input.selectionEnd;
      input.value = input.value.slice(0, from) + text + input.value.slice(to);
      var caret = from + text.length;
      try { input.setSelectionRange(caret, caret); } catch (e) { /* ignore */ }
      autosize();
      input.focus();
    }

    async function hearStop() {
      var current = recorder;
      if (!current) return;
      recorder = null;
      clearInterval(hearTimer);
      if (current.elapsedMs() < MIN_RECORD_MS) {
        current.cancel();
        hearState = 'idle';
        paintMic();
        hintEl.textContent = HINT_TEXT;
        return;
      }
      hearState = 'transcribing';
      paintMic();
      hintEl.textContent = '识别中…';
      try {
        var clip = await current.stop();
        if (clip === null) { flash('没录到声音'); return; }
        if (clip.peak < SILENCE_PEAK) { flash('没听到声音，检查一下麦克风'); return; }
        if (closed || !root.isConnected) return;
        var outcome = await hearAudio(hearUrl, toBase64(clip.wave));
        if (closed || !root.isConnected) return;
        if (!outcome.ok) { flash(describeHearFailure(outcome)); return; }
        var said = String(outcome.text || '').trim();
        if (said === '') { flash('没听清，再说一次'); return; }
        insertText(said);
      } catch (e) {
        flash('录音出错：' + (e && e.message ? e.message : String(e)));
      } finally {
        hearState = 'idle';
        paintMic();
        if (!closed) hintEl.textContent = HINT_TEXT;
      }
    }

    async function hearStart() {
      if (hearState !== 'idle' || closed) return;
      if (!canRecord()) { flash('这台机器没有可用的麦克风'); return; }
      if (hearUrl === '') { flash('这个入口没有接上识别地址'); return; }
      hearState = 'starting';
      releasedEarly = false;
      paintMic();
      hintEl.textContent = '正在打开麦克风…';
      try {
        recorder = await startRecording();
      } catch (e) {
        hearState = 'idle';
        paintMic();
        hintEl.textContent = HINT_TEXT;
        flash('打不开麦克风：' + (e && e.message ? e.message : String(e)));
        return;
      }
      if (releasedEarly) { void hearStop(); return; }
      if (closed) { try { recorder.cancel(); } catch (e) { /* ignore */ } recorder = null; hearState = 'idle'; return; }
      hearState = 'recording';
      paintMic();
      hearTimer = setInterval(function () {
        var rec = recorder;
        if (!rec) return;
        if (rec.elapsedMs() >= MAX_RECORD_MS) { void hearStop(); return; }
        var total = Math.floor(rec.elapsedMs() / 1000);
        var sec = String(total % 60);
        hintEl.textContent = '录音中 ' + Math.floor(total / 60) + ':' + (sec.length < 2 ? '0' + sec : sec) + ' · 松开结束';
      }, 200);
    }

    micBtn.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      e.preventDefault();
      try { micBtn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      void hearStart();
    });
    function onMicRelease() {
      if (hearState === 'starting') { releasedEarly = true; return; }
      if (hearState === 'recording') void hearStop();
    }
    micBtn.addEventListener('pointerup', onMicRelease);
    micBtn.addEventListener('pointercancel', onMicRelease);

    /* ---------------- 朗读 ---------------- */
    function speakReply(text) {
      if (!speakOn || !text) return;
      try {
        if (S && typeof S.speakNotice === 'function') S.speakNotice(text);
      } catch (e) {
        console.warn('[dsh-maid-chat] 朗读失败', e);
      }
    }
    speakBtn.addEventListener('click', function () {
      speakOn = !speakOn;
      if (speakOn) speakBtn.setAttribute('data-on', '1');
      else speakBtn.removeAttribute('data-on');
      flash(speakOn ? '已开启朗读' : '已关闭朗读');
    });

    /* ---------------- 复制 / 重试 / 回到底部 ---------------- */
    function copyText(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () { flash('已复制'); }, fallback);
          return;
        }
      } catch (e) { /* ignore */ }
      fallback();
      function fallback() {
        try {
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
          flash('已复制');
        } catch (e) {
          flash('复制失败');
        }
      }
    }

    list.addEventListener('click', function (e) {
      var el = e.target;
      while (el && el !== list && !(el.classList && el.classList.contains('dsh-maid-msg'))) el = el.parentNode;
      if (!el || el === list) return;
      copyText(String(el.textContent || ''));
    });

    retryBtn.addEventListener('click', function () {
      if (!lastFailed || sending) return;
      var failed = lastFailed;
      lastFailed = null;
      retryBtn.removeAttribute('data-on');
      input.value = failed.text;
      autosize();
      if (failed.att) setAttachment(failed.att);
      void send();
    });

    pill.addEventListener('click', function () { scrollToBottom(); updatePill(); });
    list.addEventListener('scroll', updatePill);

    /* 粘贴图片：记事本里 Ctrl+V 的图直接变成待发送附件 */
    root.addEventListener('paste', function (e) {
      if (closed) return;
      var dt = e.clipboardData;
      if (!dt) return;
      var list0 = dt.items || [];
      for (var i = 0; i < list0.length; i++) {
        var it = list0[i];
        if (it && typeof it.type === 'string' && it.type.indexOf('image/') === 0) {
          var file = it.getAsFile ? it.getAsFile() : null;
          if (file) {
            e.preventDefault();
            void setImageFile(file);
            return;
          }
        }
      }
    });

    /* ---------------- 网络 ---------------- */
    function normHistory(raw) {
      var out = [];
      if (!raw || !Array.isArray(raw.messages)) return out;
      for (var i = 0; i < raw.messages.length; i++) {
        var m = raw.messages[i];
        if (!m || typeof m.content !== 'string') continue;
        out.push({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: m.content,
          ts: m.ts
        });
      }
      return out;
    }

    async function loadHistory() {
      loading = true;
      render();
      try {
        var res = await fetch(chatUrl + '&rounds=' + HISTORY_ROUNDS, {
          method: 'GET',
          cache: 'no-store',
          signal: AbortSignal.timeout(15000)
        });
        var raw = await res.json().catch(function () { return null; });
        if (raw && raw.ok === true) {
          items = normHistory(raw);
        } else if (raw && raw.message) {
          flash('读取历史失败：' + raw.message);
        }
      } catch (e) {
        /* 首次没历史、或桥接还没就绪：静默，直接从空列表开始 */
        console.info('[dsh-maid-chat] 读取历史失败（忽略）', e && e.message ? e.message : e);
      } finally {
        loading = false;
        render();
        scrollToBottom();
        place();
      }
    }

    async function send() {
      if (closed || sending) return;
      var text = input.value.trim();
      if (!text && !attachment) return;
      if (!text && attachment) text = '看看这个';
      hideTip();
      var att = attachment;

      items.push({ role: 'user', content: text, ts: Date.now() });
      var placeholder = { role: 'assistant', content: '' };
      items.push(placeholder);
      input.value = '';
      autosize();
      setAttachment(null);
      detectCallsign(text);
      detectTopic(text);
      var actKind = actOnText(text, currentSprite());
      render();
      scrollToBottom();
      setBusy(true);
      if (actKind) applyAct(actKind);

      var body = { text: memoryContext() + text };
      if (att) body.attachment = { mediaType: att.mediaType, data: att.data };
      controller = typeof AbortController === 'function' ? new AbortController() : null;
      var mySignal = controller ? controller.signal : AbortSignal.timeout(SEND_TIMEOUT_MS);

      try {
        var res = await fetch(chatUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: mySignal
        });
        var raw = await res.json().catch(function () { return null; });
        if (!raw || typeof raw !== 'object') throw new Error('对话响应非法');
        if (raw.ok !== true) {
          items.pop();
          items.pop();
          lastFailed = { text: text, att: att };
          retryBtn.setAttribute('data-on', '1');
          render();
          flash('对话失败：' + (raw.message || raw.reason || '未知原因'));
        } else {
          placeholder.content = typeof raw.text === 'string' ? raw.text : '';
          if (placeholder.content === '') placeholder.content = '（她没有说话）';
          placeholder.ts = Date.now();
          lastFailed = null;
          retryBtn.removeAttribute('data-on');
          bumpAffinity();
          render();
          scrollToBottom();
          speakReply(placeholder.content);
          if (typeof opts.onSent === 'function') {
            try { opts.onSent(); } catch (e) { console.warn('[dsh-maid-chat] onSent 失败', e); }
          }
        }
      } catch (e) {
        var aborted = e && (e.name === 'AbortError' || /abort/i.test(String(e.name || '') + String(e.message || '')));
        items.pop();
        if (aborted) {
          items.push({ role: 'assistant', content: '（已停下，等你接着说）', ts: Date.now() });
          render();
          scrollToBottom();
          flash('已停止等待回复');
        } else {
          items.pop();
          lastFailed = { text: text, att: att };
          retryBtn.setAttribute('data-on', '1');
          render();
          flash('对话异常：' + (e && e.message ? e.message : String(e)));
        }
      } finally {
        controller = null;
        setBusy(false);
        place();
        if (!closed) input.focus();
      }
    }

    async function clearAll() {
      if (sending) return;
      try {
        var res = await fetch(chatUrl, { method: 'DELETE', signal: AbortSignal.timeout(15000) });
        var raw = await res.json().catch(function () { return null; });
        if (raw && raw.ok === true) {
          items = [];
          render();
          flash('已清空');
        } else {
          flash('清空失败：' + ((raw && raw.message) || '未知原因'));
        }
      } catch (e) {
        flash('清空异常：' + (e && e.message ? e.message : String(e)));
      }
    }

    /* 清空要连点两次确认（不用 window.confirm：置顶透明窗里模态框容易挡在后面） */
    var clearArmedAt = 0;
    function onClearClick() {
      var now = Date.now();
      if (now - clearArmedAt > 3000) {
        clearArmedAt = now;
        flash('再点一次 🧹 确认清空');
        return;
      }
      clearArmedAt = 0;
      void clearAll();
    }

    /* ---------------- 输入 ---------------- */
    function autosize() {
      input.style.height = 'auto';
      input.style.height = Math.min(104, input.scrollHeight) + 'px';
    }

    var composing = false;
    input.addEventListener('compositionstart', function () { composing = true; });
    input.addEventListener('compositionend', function () { composing = false; });
    input.addEventListener('input', function () {
      autosize();
      syncSlash();
    });
    input.addEventListener('keydown', function (e) {
      if (slashOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        moveSlash(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (slashOpen && e.key === 'Escape') {
        e.preventDefault();
        closeSlash();
        return;
      }
      if (e.key !== 'Enter') return;
      if (e.isComposing || composing || e.keyCode === 229) return;
      if (slashOpen && !e.shiftKey && slashPool.length > 0) {
        e.preventDefault();
        runQuick(slashPool[slashSel]);
        return;
      }
      if (e.shiftKey) return;
      e.preventDefault();
      void send();
    });
    sendBtn.addEventListener('click', function () {
      if (sending) {
        try { if (controller) controller.abort(); } catch (e) { /* ignore */ }
        return;
      }
      void send();
    });
    clearBtn.addEventListener('click', onClearClick);
    themeBtn.addEventListener('click', cycleTheme);
    lookBtn.addEventListener('click', function () { void takeLook(); });
    zoomChip.addEventListener('click', function () { if (pickOpen) closePick(); else openPick(); });
    watchChip.addEventListener('click', toggleWatch);
    posChip.addEventListener('click', togglePos);
    exportBtn.addEventListener('click', exportChat);
    closeBtn.addEventListener('click', function () { close(); });

    function onKeyDown(e) {
      if (closed) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (pickOpen) { closePick(); return; }
        close();
      }
    }
    document.addEventListener('keydown', onKeyDown, true);

    function onResize() { place(); }
    window.addEventListener('resize', onResize);

    /* ---------------- 生命周期 ---------------- */
    function close() {
      if (closed) return;
      closed = true;
      stopWatch();
      clearInterval(hearTimer);
      if (recorder) {
        try { recorder.cancel(); } catch (e) { /* ignore */ }
        recorder = null;
      }
      hearState = 'idle';
      pickOpen = false;
      if (memTimer) { clearTimeout(memTimer); memTimer = null; writeMemoryRaw(mem); }
      try { if (controller) controller.abort(); } catch (e) { /* ignore */ }
      try { document.removeEventListener('keydown', onKeyDown, true); } catch (e) { /* ignore */ }
      try { window.removeEventListener('resize', onResize); } catch (e) { /* ignore */ }
      if (flashTimer) { clearTimeout(flashTimer); flashTimer = null; }
      try { root.remove(); } catch (e) { /* ignore */ }
      if (typeof opts.onClose === 'function') {
        try { opts.onClose(); } catch (e) { console.warn('[dsh-maid-chat] onClose 失败', e); }
      }
    }

    render();
    place();
    autosize();
    applyTheme();
    updateMood();
    paintMemory();
    paintName();
    titleEl.addEventListener('dblclick', function (e) {
      e.preventDefault();
      beginRename();
    });
    titleEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); endRename(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endRename(false); }
    });
    titleEl.addEventListener('blur', function () { endRename(true); });
    memorBar.addEventListener('click', function () {
      memMoreOpen = !memMoreOpen;
      paintMemory();
    });
    void readMemoryRaw().then(function (raw) {
      if (closed) return;
      mem = normalizeMemory(raw);
      /* 记忆文件里存着她叫什么 —— 换机器打开也还是那个名字 */
      if (mem.petName && mem.petName !== petName) {
        petName = mem.petName;
        saveName(petName);
        paintName();
        render();
      } else if (!mem.petName) {
        mem.petName = petName;
        scheduleMemorySave();
      }
      if (mem.topics.length > 0 || mem.rounds > 0) {
        affinity = Math.max(affinity, mem.affinity || 0);
        writePrefs(AFFINITY_KEY, affinity);
      }
      memReady = true;
      paintMemory();
      updateMood();
    });
    void loadHistory();
    setTimeout(function () { if (!closed) input.focus(); }, 30);

    if (opts.initialImage) void setImageFile(opts.initialImage);
    if (opts.initialEncoded) setEncoded(opts.initialEncoded);

    return {
      el: root,
      close: close,
      flash: flash,
      /* 宠物窗口每次移动都会回调它（sprite.js:183 `this.chatMount?.refreshLayout()`）：
         原版对话框用它跟着窗口重新排版。缺了它，任何位移——拖动、抛掷、宿主 /position——
         都会在 sendBounds 里抛 TypeError，宠物内部坐标变了但窗口不动（"她怎么都不动" 的真凶）。 */
      refreshLayout: function () { try { place(); } catch (e) { /* 排版失败不影响移动 */ } },
      setImageFile: setImageFile,
      setEncoded: setEncoded,
      startHear: function () { void hearStart(); },
      stopHear: function () { void hearStop(); },
      isHearing: function () { return hearState === 'recording'; },
    };
  }

  S.mountChatDialog = mountChatPanel;
  console.info('[dsh-maid-chat] 桌宠常驻对话窗已接管（PetShared.mountChatDialog 被覆盖）');

  /* ---------------- 全局热键（maid-main.js 在主进程注册 Ctrl+Shift+L） ----------------
   * 收到事件后**不自己造窗口**，而是调用宠物自己的 showChatFromMenu()：
   * 那条路径会顺手把 chatMount / chatOpen / setInteractive / 可点区域全部记账，
   * 自己造窗会漏掉这些，窗口就会「看得见、点不动」。 */
  function currentSprite() {
    try {
      if (typeof sprites !== 'undefined' && sprites && sprites.length) return sprites[0];
    } catch (e) { /* 不是宠物宿主，忽略 */ }
    return null;
  }

  /* ---------------- 会走动：让「去角落待着」变成真的位移 ----------------
   * 原来的对话通道只有文字 + 动画点播（宿主 chatWithPet 里 generated.action 只喂 playback），
   * 没有任何移动出口，所以她说「我去角落」却纹丝不动。这里补的是渲染端位移：
   * 直接调 sprite 自己的 moveToCenter(rx, ry, 'line', ms)——归一化坐标、内部会夹到可达区域、
   * 并顺带停掉漫游；「回来」走 goHome() 回配置角落。不新增窗口、不改宿主协议。 */
  var CORNERS = {
    tl: { x: 0.12, y: 0.14, label: '左上角' },
    tr: { x: 0.88, y: 0.14, label: '右上角' },
    bl: { x: 0.12, y: 0.86, label: '左下角' },
    br: { x: 0.88, y: 0.86, label: '右下角' }
  };
  /* 九宫格：面板上点哪块她就去哪块，也可以直接说「去中间」「去左边」。 */
  var POS_MAP = {
    tl: { x: 0.12, y: 0.14, label: '左上' },
    tc: { x: 0.5, y: 0.12, label: '上中' },
    tr: { x: 0.88, y: 0.14, label: '右上' },
    ml: { x: 0.12, y: 0.5, label: '左中' },
    mc: { x: 0.5, y: 0.5, label: '正中' },
    mr: { x: 0.88, y: 0.5, label: '右中' },
    bl: { x: 0.12, y: 0.86, label: '左下' },
    bc: { x: 0.5, y: 0.88, label: '下中' },
    br: { x: 0.88, y: 0.86, label: '右下' }
  };
  function posOf(kind) {
    return Object.prototype.hasOwnProperty.call(POS_MAP, kind) ? POS_MAP[kind] : null;
  }
  var MOVE_AWAY = ['角落', '一边去', '一边待', '边上', '旁边', '躲起来', '躲一边', '别挡', '不挡', '让开',
    '走开', '挪开', '闪开', '待着去', '站好', '去那边', '别吵', '安静待', '别晃'];
  var MOVE_BACK = ['回来', '过来', '回原位', '回到原位', '回原来', '别跑', '过来抱'];
  /* 方位词 → 九宫格。先判「上/下 + 左/右」的组合，再判单轴。 */
  function explicitCorner(text) {
    if (/左上/.test(text)) return 'tl';
    if (/右上/.test(text)) return 'tr';
    if (/左下/.test(text)) return 'bl';
    if (/右下/.test(text)) return 'br';
    if (/中间|正中|中央|中心|屏幕中/.test(text)) return 'mc';
    if (/上边|上边儿|上方|上面|顶部|最上面|靠上/.test(text)) return 'tc';
    if (/下边|下边儿|下方|下面|底部|最下面|靠下|任务栏/.test(text)) return 'bc';
    if (/左边|左面|左侧|靠左|最左/.test(text)) return 'ml';
    if (/右边|右面|右侧|靠右|最右/.test(text)) return 'mr';
    return null;
  }
  function spriteCenter(sprite) {
    try {
      if (typeof VIEW === 'undefined' || !VIEW || !VIEW.w || !VIEW.h) return null;
      var x = (sprite.pos.x + (sprite.halfW || 0)) / VIEW.w;
      var y = (sprite.pos.y + (sprite.halfH || 0)) / VIEW.h;
      if (!isFinite(x) || !isFinite(y)) return null;
      return { x: x, y: y };
    } catch (e) { return null; }
  }
  /* 没说具体哪个角就挑离她最远的角——「去找个角落」要的是「离开视线中心」 */
  function farthestCorner(sprite) {
    var at = spriteCenter(sprite);
    if (!at) return 'br';
    var best = 'br';
    var bestD = -1;
    for (var key in CORNERS) {
      if (!Object.prototype.hasOwnProperty.call(CORNERS, key)) continue;
      var dx = CORNERS[key].x - at.x;
      var dy = CORNERS[key].y - at.y;
      var d = dx * dx + dy * dy;
      if (d > bestD) { bestD = d; best = key; }
    }
    return best;
  }
  function movePetTo(key, sprite) {
    var c = posOf(key);
    if (!c) return false;
    var s = sprite || currentSprite();
    if (!s || typeof s.moveToCenter !== 'function') return false;
    try {
      s.moveToCenter(c.x, c.y, 'line', 1100);
      return true;
    } catch (e) {
      console.warn('[dsh-maid-chat] 移动失败', e);
      return false;
    }
  }
  /* 走位素材的节奏参数。dsh-pet 的动画是 10.042 秒的 webm，前后各留 lead/tail 秒原地不动，
     中间 travel 秒走完 minDist~maxDist 像素 —— 所以它的"设计速度"可以算出来：
     按设计速度走，脚才贴地。之前固定 240 px/s（比它快四倍多），看着就是在溜冰。 */
  function moveMeta(sprite, name) {
    try {
      var moves = sprite.animations && sprite.animations.moves;
      var def = (moves && moves.default) || {};
      var actions = (moves && moves.actions) || [];
      var p = {};
      for (var i = 0; i < actions.length; i += 1) {
        if (actions[i] && actions[i].name === name) { p = actions[i].params || {}; break; }
      }
      var lead = p.leadSec !== undefined ? p.leadSec : (def.leadSec !== undefined ? def.leadSec : 2);
      var tail = p.tailSec !== undefined ? p.tailSec : (def.tailSec !== undefined ? def.tailSec : 2);
      var min = p.minDist !== undefined ? p.minDist : (def.minDist !== undefined ? def.minDist : 60);
      var max = p.maxDist !== undefined ? p.maxDist : (def.maxDist !== undefined ? def.maxDist : 240);
      var travelSec = Math.max(0.4, 10.042 - lead - tail);
      return { name: name, lead: lead, tail: tail, speed: ((min + max) / 2) / travelSec };
    } catch (e) { return null; }
  }
  /* 按距离挑素材。她是侧视图，任何方向在画面上都只能"侧着走"，所以不必按方向挑；
     真正要紧的是**脚步节奏和窗口速度匹配**：近了用走，远了用跑，速度差靠 playbackRate 补。 */
  function pickMoveAnim(sprite, dx, dy, dist) {
    try {
      var actions = (sprite.animations && sprite.animations.moves && sprite.animations.moves.actions) || [];
      var names = [];
      for (var i = 0; i < actions.length; i += 1) {
        if (actions[i] && actions[i].name) names.push(actions[i].name);
      }
      if (!names.length) return null;
      var find = function (re) {
        for (var j = 0; j < names.length; j += 1) { if (re.test(names[j])) return names[j]; }
        return null;
      };
      if (dist > 260) return find(/奔跑|跑/) || find(/走/) || names[0];
      return find(/走/) || find(/奔跑/) || names[0];
    } catch (e) { return null; }
  }
  /* 走过去：播它自己的走位素材，窗口按**素材的设计速度**跟着走（脚贴地），
     距离长了按比例提 playbackRate（素材整体加速，节奏仍然是它的），最多 2.6 倍。 */
  function walkPetTo(kind, sprite, onArrive) {
    var c = posOf(kind);
    var s = sprite || currentSprite();
    if (!c || !s) return false;
    if (typeof s.sendBounds !== 'function' || typeof s.moveToCenter !== 'function') {
      /* 拿不到可插值的位移接口：直接滑过去，但**到位回调不能丢**，否则宿主位置不会同步 */
      var flat0 = movePetTo(kind, s);
      if (flat0 && onArrive) { try { onArrive(); } catch (e0) { } }
      return flat0;
    }
    var W = 0, H = 0;
    try { if (typeof VIEW !== 'undefined' && VIEW && VIEW.w && VIEW.h) { W = VIEW.w; H = VIEW.h; } } catch (e) { }
    if (!W || !H) {
      var flat = movePetTo(kind, s);
      if (flat && onArrive) onArrive();
      return flat; /* 拿不到工作区尺寸就退回直滑 */
    }
    var hw = s.halfW || 0, hh = s.halfH || 0;
    var sx = s.pos.x + hw, sy = s.pos.y + hh;
    var tx = c.x * W, ty = c.y * H;
    var dx = tx - sx, dy = ty - sy;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (!isFinite(dist) || dist < 10) { if (onArrive) onArrive(); return true; }
    var animName = pickMoveAnim(s, dx, dy, dist);
    var meta = animName ? moveMeta(s, animName) : null;
    var designed = meta && isFinite(meta.speed) && meta.speed > 1 ? meta.speed : 26;
    /* 目标：整体用时 1.2~6 秒（太快像瞬移，太慢让人等），速度差全交给 playbackRate，
       这样脚步频率始终跟着实际速度走，不会出现"脚在原地滑"的观感。 */
    var totalSec = Math.max(1.2, Math.min(6.0, dist / 160));
    var want = dist / totalSec;
    var rate = Math.max(0.8, Math.min(3.2, want / designed));
    var speed = designed * rate;
    var dur = (dist / speed) * 1000;
    var fade = Math.min(260, dur * 0.25);
    /* 匀速中段 + 两端各 fade 毫秒加速/减速：位移曲线在两端是抛物线，中间斜率恒定 */
    var at = function (t) {
      if (t <= 0) return 0;
      if (t >= dur) return 1;
      if (t < fade) return (t * t) / (2 * fade * dur);
      if (t > dur - fade) { var u = dur - t; return 1 - (u * u) / (2 * fade * dur); }
      return (fade / 2 + (t - fade)) / dur;
    };
    try {
      s.stopMove(); /* 停掉内置漫游/弹簧，别和这两条腿抢窗口 */
      if (animName && typeof s.switchTo === 'function') {
        s.facing = dx >= 0 ? 'right' : 'left'; /* facing 必须在 switchTo 之前：它在 onReady 里贴 scaleX(-1) */
        s.switchTo(animName, true);
      }
      s.walkToken = (s.walkToken || 0) + 1;
      var token = s.walkToken;
      /* 只循环"在走"的那一段：素材前后各留 lead/tail 秒的起步/收势（奔跑那条 tail 长达 4.8 秒，
         整段循环会让一半时间都在收势，看着像站着不动），所以播到 dur-tail 就跳回 lead。 */
      var seg = function (el) {
        if (!el || !meta) return;
        var total = el.duration;
        if (!isFinite(total) || total <= 0) total = 10.042;
        var end = total - meta.tail;
        if (end <= meta.lead + 0.1) return;
        var ct = el.currentTime;
        if (ct >= end || ct < meta.lead - 0.05) {
          try { el.currentTime = meta.lead; } catch (e1) { }
        }
      };
      /* 素材循环播 + 按 rate 加速：loop 开着做兜底，免得中途 ended 掉回待机 */
      var tune = function () {
        var el = s.front === 0 ? s.videoA : s.videoB;
        if (!el) return;
        try { el.loop = true; el.playbackRate = rate; } catch (e2) { }
        seg(el);
      };
      tune();
      setTimeout(tune, 120);
      setTimeout(tune, 400);
      var t0 = performance.now();
      var step = function () {
        if (s.walkToken !== token) return; /* 被新的走动/拖动接管 */
        if (s.dragState && s.dragState.active) { s.walkToken += 1; return; }
        var t = performance.now() - t0;
        var k = at(t);
        seg(s.front === 0 ? s.videoA : s.videoB);
        s.sendBounds(sx - hw + dx * k, sy - hh + dy * k);
        if (t < dur) { requestAnimationFrame(step); return; }
        s.sendBounds(tx - hw, ty - hh);
        s.customPos = { rx: c.x, ry: c.y };
        var el2 = s.front === 0 ? s.videoA : s.videoB;
        try { if (el2) { el2.loop = false; el2.playbackRate = 1; } } catch (e3) { }
        try { if (typeof s.handleEnded === 'function') s.handleEnded(); } catch (e4) { }
        /* 到位之后才通知外面（同步宿主位置）：提前发会让宿主再回一条同类位移指令，
           两套驱动同时拉窗口，走起来一抖一抖。 */
        if (onArrive) { try { onArrive(); } catch (e5) { } }
      };
      requestAnimationFrame(step);
      return true;
    } catch (e) {
      console.warn('[dsh-maid-chat] 走过去失败，退回直滑', e);
      var back = movePetTo(kind, s);
      if (back && onArrive) onArrive();
      return back;
    }
  }
  function petGoHome(sprite) {
    var s = sprite || currentSprite();
    if (!s) return false;
    try {
      if (typeof s.goHome === 'function') { s.goHome(); return true; }
      if (typeof s.moveToCenter === 'function') { s.moveToCenter(0.5, 0.5, 'line', 900); return true; }
    } catch (e) {
      console.warn('[dsh-maid-chat] 回到原位失败', e);
    }
    return false;
  }
  /* 从一句话里判断「该不该动、动到哪」：显式方位 > 离开类 > 回来类，都没有就返回空串 */
  function actOnText(text, sprite) {
    if (typeof text !== 'string' || text === '') return '';
    var ex = explicitCorner(text);
    if (ex) return ex;
    var i;
    for (i = 0; i < MOVE_BACK.length; i++) {
      if (text.indexOf(MOVE_BACK[i]) >= 0) return 'home';
    }
    for (i = 0; i < MOVE_AWAY.length; i++) {
      if (text.indexOf(MOVE_AWAY[i]) >= 0) return farthestCorner(sprite || currentSprite());
    }
    return '';
  }

  /* 宿主位移接口：POST <prefix>/position?pet=<id>&surface=desktop  {x,y,mode,duration}
     见 dsh-pet 的 decidePosition：x/y 会被 clamp 到 0..1，line 模式必须带非负 duration。 */
  function hostMove(x, y, petId, surface) {
    var base = typeof BASE === 'string' ? BASE : '';
    var url = base + '/position?pet=' + encodeURIComponent(petId || 'main') + '&surface=' +
      encodeURIComponent(surface || 'desktop');
    dbg('hostMove POST ' + url);
    try {
      return fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ x: x, y: y, mode: 'line', duration: 1100 })
      }).then(function (res) {
        return res.json().catch(function () { return null; });
      }).then(function (raw) {
        if (raw && raw.ok === true) return { ok: true };
        return { ok: false, message: (raw && (raw.message || raw.reason)) || '宿主返回异常' };
      }).catch(function (e) {
        return { ok: false, message: String((e && e.message) || e) };
      });
    } catch (e) {
      return Promise.resolve({ ok: false, message: String((e && e.message) || e) });
    }
  }
  /* 排障：渲染端写不了文件，交给主进程追加到 userData\dsh-maid-debug.log */
  function dbg(text) {
    try {
      if (window.petBridge && typeof window.petBridge.debugLog === 'function') {
        window.petBridge.debugLog(text);
      }
    } catch (e) { /* ignore */ }
  }
  function spriteInfo() {
    var s = currentSprite();
    if (!s) return 'sprite=null';
    var view = 'VIEW=none';
    try {
      if (typeof VIEW !== 'undefined' && VIEW) view = 'VIEW=' + VIEW.w + 'x' + VIEW.h;
    } catch (e) { /* ignore */ }
    var pos = 'pos=none';
    try {
      if (s.pos) pos = 'pos=' + Math.round(s.pos.x) + ',' + Math.round(s.pos.y);
    } catch (e) { /* ignore */ }
    var move = typeof s.moveToCenter === 'function' ? 'moveToCenter=yes' : 'moveToCenter=no';
    return 'sprite=ok pet=' + ((s.pet && s.pet.id) || '?') + ' ' + view + ' ' + pos + ' ' + move;
  }
  /* 自测入口：供 TMP 排障块 / 控制台调用，正常路径不用 */
  S.__dmcTest = {
    actOnText: actOnText,
    hostMove: hostMove,
    spriteInfo: spriteInfo,
    corners: CORNERS,
    posMap: POS_MAP,
    posOf: posOf,
    walkTo: walkPetTo,
    pickMoveAnim: pickMoveAnim,
    moveMeta: moveMeta,
    dbg: dbg
  };

  window.addEventListener('dsh-maid-hotkey', function () {
    var sprite = currentSprite();
    if (sprite && typeof sprite.showChatFromMenu === 'function') {
      try {
        sprite.showChatFromMenu();
        return;
      } catch (e) {
        console.warn('[dsh-maid-chat] 热键打开失败，改用兜底路径', e);
      }
    }
    try {
      var petId = (sprite && sprite.pet && sprite.pet.id) || 'main';
      var base = typeof BASE === 'string' ? BASE : '';
      S.mountChatDialog({ petId: petId, baseUrl: base + '/chat', surface: 'desktop' });
    } catch (e) {
      console.warn('[dsh-maid-chat] 热键兜底也失败了', e);
    }
  });
})();
