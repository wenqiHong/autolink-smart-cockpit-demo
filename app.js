(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const els = {
    body: document.body,
    clock: $('#clock'),
    speedValue: $('#speedValue'),
    batteryValue: $('#batteryValue'),
    headline: $('#headline'),
    subheadline: $('#subheadline'),
    providerLabel: $('#providerLabel'),
    modelLabel: $('#modelLabel'),
    agentStatus: $('#agentStatus'),
    assistantCard: $('#assistantCard'),
    assistantMessage: $('#assistantMessage'),
    constraintRow: $('#constraintRow'),
    riskCard: $('#riskCard'),
    riskLabel: $('#riskLabel'),
    riskReason: $('#riskReason'),
    taskList: $('#taskList'),
    taskProgress: $('#taskProgress'),
    taskWorkbench: $('#taskWorkbench'),
    taskWorkbenchToggle: $('#taskWorkbenchToggle'),
    taskWorkbenchCount: $('#taskWorkbenchCount'),
    closeTaskWorkbench: $('#closeTaskWorkbench'),
    primaryAction: $('#primaryAction'),
    primaryActionText: $('#primaryActionText'),
    secondaryAction: $('#secondaryAction'),
    goalInput: $('#goalInput'),
    sendButton: $('#sendButton'),
    micButton: $('#micButton'),
    voiceVisual: $('#voiceVisual'),
    backgroundTaskCard: $('#backgroundTaskCard'),
    quickTaskCard: $('#quickTaskCard'),
    temperatureValue: $('#temperatureValue'),
    musicTitle: $('#musicTitle'),
    musicArtist: $('#musicArtist'),
    albumCenter: $('#albumCenter'),
    prevMusicButton: $('#prevMusicButton'),
    nextMusicButton: $('#nextMusicButton'),
    stopMusicButton: $('#stopMusicButton'),
    carMarker: $('#carMarker'),
    routeShadow: $('#routePath'),
    routeMain: $('.route-main'),
    navEyebrow: $('#navEyebrow'),
    navTitle: $('#navTitle'),
    navSubtitle: $('#navSubtitle'),
    turnIcon: $('#turnIcon'),
    tripBadge: $('#tripBadge'),
    tripBadgeText: $('#tripBadgeText'),
    demoSteps: $('#demoSteps'),
    privacyButton: $('#privacyButton'),
    settingsButton: $('#settingsButton'),
    settingsDrawer: $('#settingsDrawer'),
    apiKeyInput: $('#apiKeyInput'),
    saveSettings: $('#saveSettings'),
    connectionResult: $('#connectionResult'),
    traceButton: $('#traceButton'),
    traceDrawer: $('#traceDrawer'),
    traceProvider: $('#traceProvider'),
    traceModel: $('#traceModel'),
    traceList: $('#traceList'),
    resetButton: $('#resetButton'),
    toast: $('#toast'),
    confirmModal: $('#confirmModal'),
    modalIcon: $('#modalIcon'),
    modalKicker: $('#modalKicker'),
    modalTitle: $('#modalTitle'),
    modalText: $('#modalText'),
    modalConfirm: $('#modalConfirm'),
    modalCancel: $('#modalCancel')
  };

  const TOOL_LABELS = {
    navigation: '导航',
    calendar: '日程',
    message: '消息',
    food: '餐饮',
    payment: '支付',
    vehicle: '车控',
    media: '媒体',
    none: '任务'
  };

  function safeSessionGet(key) {
    try { return window.sessionStorage.getItem(key) || ''; } catch (_) { return ''; }
  }

  function safeSessionSet(key, value) {
    try {
      if (value) window.sessionStorage.setItem(key, value);
      else window.sessionStorage.removeItem(key);
    } catch (_) { /* file:// and privacy-restricted browsers may block storage */ }
  }

  const state = {
    scene: 'plan',
    driving: false,
    privacy: false,
    provider: 'local',
    model: 'Autolink Rule Agent',
    apiKey: safeSessionGet('autolink_openrouter_key'),
    currentAgentData: null,
    currentRouteModel: null,
    demoMode: 'static',
    activePlanIndex: 0,
    toolCalls: [],
    confirmHandler: null,
    recognition: null,
    listening: false,
    backgroundMusic: false,
    quickTaskTimer: null,
    quickDismissTimer: null
  };

  const defaultPlan = [
    { id: 'start', title: '从公司出发', subtitle: '已根据当前时间生成返程计划', time: '17:35', status: 'active', tool: 'navigation', requires_confirmation: false },
    { id: 'school', title: '到达小雨学校', subtitle: '预计 18:12，到校提前 8 分钟', time: '18:12', status: 'pending', tool: 'navigation', requires_confirmation: false },
    { id: 'pickup', title: '接到小雨', subtitle: '东门临时停车区', time: '18:20', status: 'pending', tool: 'message', requires_confirmation: true },
    { id: 'meal', title: '顺路取晚餐', subtitle: '绕行约 4 分钟，支付需停车后确认', time: '18:32', status: 'pending', tool: 'food', requires_confirmation: true },
    { id: 'home', title: '安全到家', subtitle: '预计剩余电量 17%', time: '18:55', status: 'pending', tool: 'navigation', requires_confirmation: false }
  ];

  const standbyPlan = [
    { id: 'standby', title: '等待出行指令', subtitle: '输入目的地、返程安排或临时变更后生成任务流', time: '待机', status: 'active', tool: 'none', requires_confirmation: false }
  ];

  const scenes = {
    standby: {
      speed: 0,
      battery: '31%',
      driving: false,
      headline: 'Autolink 待机',
      subheadline: '等待语音或文字出行指令',
      assistant: '请说出目的地、返程安排或临时变更，我会生成路线、任务流和必要确认。',
      constraints: ['等待指令', '隐私默认边界', '敏感操作需确认'],
      risk: ['low', '安全等级 · 低', '当前未执行任何导航或对外操作'],
      nav: ['待机 · 等待指令', '请说出目的地', '例如：我想去奶茶店喝杯奶茶', '•'],
      badge: ['待机中', 'normal'],
      marker: 'translate(160 480)',
      primary: '输入指令',
      secondary: '使用示例',
      plan: standbyPlan,
      trace: [
        { tool: 'agent', action: '等待目标输入', status: 'idle', summary: '暂未调用路线、消息、支付或车控能力。' }
      ]
    },
    plan: {
      speed: 0,
      battery: '31%',
      driving: false,
      headline: '今晚回家计划',
      subheadline: '接小雨 · 顺路取晚餐 · 安全回家',
      assistant: '我已把导航、到校时间、取餐和车辆电量组织成一条可执行任务流。',
      constraints: ['18:20 前到校', '绕行 ≤ 5 分钟', '支付需确认', '到家电量 ≥ 15%'],
      risk: ['low', '安全等级 · 低', '当前处于停车状态，计划可完整确认'],
      nav: ['下一步 · 3.2 km', '前往小雨学校', '预计 18:12 到达，提前 8 分钟', '↗'],
      badge: ['时间充足', 'normal'],
      marker: 'translate(160 480)',
      primary: '按此计划出发',
      secondary: '调整计划',
      plan: defaultPlan,
      trace: [
        { tool: 'calendar', action: '读取放学时间', status: 'ready', summary: '确认小雨 18:20 放学。' },
        { tool: 'navigation', action: '规划路线', status: 'ready', summary: '比较先取餐与先接孩子两种路线。' },
        { tool: 'vehicle', action: '检查电量', status: 'ready', summary: '到家预计剩余 17%，无需补能。' },
        { tool: 'food', action: '搜索顺路餐厅', status: 'ready', summary: '找到绕行约 4 分钟的取餐点。' }
      ]
    },
    drive: {
      speed: 52,
      battery: '29%',
      driving: true,
      headline: '正在前往小雨学校',
      subheadline: '驾驶模式已自动降低信息密度',
      assistant: '我会持续监控路况。驾驶中只保留导航、当前任务和必要确认。',
      constraints: ['18:20 前到校', '低打扰模式', '复杂操作停车后处理'],
      risk: ['low', '安全等级 · 低', '当前路线时间充足，非必要信息已折叠'],
      nav: ['下一步 · 3.2 km', '前方路口右转', '预计 18:12 到达，时间充足', '↗'],
      badge: ['驾驶模式', 'normal'],
      marker: 'translate(390 320)',
      primary: '语音唤醒 Agent',
      secondary: '暂停晚餐任务',
      plan: [
        { ...defaultPlan[0], status: 'done' },
        { ...defaultPlan[1], status: 'active' },
        defaultPlan[2], defaultPlan[3], defaultPlan[4]
      ],
      trace: [
        { tool: 'vehicle', action: '读取驾驶状态', status: 'ready', summary: '车速 52 km/h，切换低打扰界面。' },
        { tool: 'navigation', action: '持续监控 ETA', status: 'ready', summary: '预计 18:12 到校，提前 8 分钟。' },
        { tool: 'safety', action: '延迟复杂操作', status: 'deferred', summary: '支付和长文本被推迟到停车后。' }
      ]
    },
    incident: {
      speed: 46,
      battery: '27%',
      driving: true,
      headline: '前方拥堵，建议切换路线',
      subheadline: '原路线预计迟到 2 分钟，替代路线仍可准时到校',
      assistant: '我已找到一条 18:17 到校的替代路线。多行驶 3 公里，当前电量足够。',
      constraints: ['18:20 前到校', '路线变更需确认', '仅显示两个选项'],
      risk: ['high', '安全等级 · 高', '原路线存在迟到风险，需要驾驶中快速确认'],
      nav: ['路线变化 · 需要确认', '切换新路线可提前 5 分钟', '预计 18:17 到达，多行驶 3 km', '↱'],
      badge: ['可能迟到', 'danger'],
      marker: 'translate(525 262)',
      primary: '切换新路线',
      secondary: '保持原路线',
      plan: [
        { ...defaultPlan[0], status: 'done' },
        { ...defaultPlan[1], status: 'active', time: '18:17', subtitle: '替代路线多行驶 3 公里，仍提前 3 分钟' },
        defaultPlan[2], defaultPlan[3], defaultPlan[4]
      ],
      trace: [
        { tool: 'navigation', action: '检测拥堵', status: 'ready', summary: '原路线 ETA 变为 18:22。' },
        { tool: 'navigation', action: '生成替代路线', status: 'needs_confirmation', summary: '替代路线 ETA 18:17，多行驶 3 公里。' },
        { tool: 'vehicle', action: '复核电量', status: 'ready', summary: '改道后仍可保持到家电量高于 15%。' }
      ]
    },
    school: {
      speed: 0,
      battery: '25%',
      driving: false,
      headline: '已到达学校东门',
      subheadline: '车辆已停稳，接人模式已生成',
      assistant: '我已把停车位置、到达消息和后续取餐任务提升到前台。',
      constraints: ['临停 ≤ 15 分钟', '发送消息需确认', '乘客隐私隔离'],
      risk: ['medium', '安全等级 · 中', '向老师或家人发送消息属于对外操作，需要确认'],
      nav: ['已到达 · 东门', '等待小雨上车', '临时停车区可停留 15 分钟', '●'],
      badge: ['接人模式', 'normal'],
      marker: 'translate(618 218)',
      primary: '确认已接到小雨',
      secondary: '联系老师',
      plan: [
        { ...defaultPlan[0], status: 'done' },
        { ...defaultPlan[1], status: 'done' },
        { ...defaultPlan[2], status: 'active' },
        defaultPlan[3], defaultPlan[4]
      ],
      trace: [
        { tool: 'navigation', action: '到达围栏触发', status: 'ready', summary: '车辆进入学校东门区域并停稳。' },
        { tool: 'message', action: '准备到达消息', status: 'needs_confirmation', summary: '已生成“我已经到东门了”。' },
        { tool: 'ui', action: '生成接人工作台', status: 'ready', summary: '提升联系人与后续任务，隐藏无关信息。' }
      ]
    },
    payment: {
      speed: 0,
      battery: '21%',
      driving: false,
      headline: '顺路餐厅 · 取餐区',
      subheadline: '订单已准备，停车后才展示支付确认',
      assistant: '晚餐订单金额为 68 元。支付属于高风险操作，需要你主动确认。',
      constraints: ['车辆必须停稳', '支付需身份确认', '不自动保存支付偏好'],
      risk: ['high', '安全等级 · 高', '支付涉及资金，必须停车并由用户主动授权'],
      nav: ['停车状态 · 可确认', '晚餐订单待支付', '68 元 · 预计 18:37 取餐完成', '¥'],
      badge: ['等待支付', 'warning'],
      marker: 'translate(850 208)',
      primary: '确认支付 68 元',
      secondary: '取消订单',
      plan: [
        { ...defaultPlan[0], status: 'done' },
        { ...defaultPlan[1], status: 'done' },
        { ...defaultPlan[2], status: 'done' },
        { ...defaultPlan[3], status: 'active', time: '18:37' },
        defaultPlan[4]
      ],
      trace: [
        { tool: 'food', action: '确认订单状态', status: 'ready', summary: '餐厅已接单，预计 18:37 可取。' },
        { tool: 'safety', action: '验证停车状态', status: 'ready', summary: '车速为 0，允许展示支付卡。' },
        { tool: 'payment', action: '请求支付授权', status: 'needs_confirmation', summary: '68 元订单等待用户确认。' }
      ]
    },
    finish: {
      speed: 0,
      battery: '17%',
      driving: false,
      headline: '已安全到家',
      subheadline: '接孩子、取晚餐、回家任务全部完成',
      assistant: '本次返程仅比原计划延迟 1 分钟，全程没有执行未经确认的高风险操作。',
      constraints: ['长期记忆需授权', '行程数据可删除', '默认流程可撤销'],
      risk: ['low', '安全等级 · 低', '任务已完成，是否保存长期偏好由用户决定'],
      nav: ['任务完成 · 18:56', '今晚返程已完成', '到家剩余电量 17%', '✓'],
      badge: ['任务完成', 'normal'],
      marker: 'translate(926 332)',
      primary: '设为工作日默认流程',
      secondary: '仅本次使用',
      plan: [
        { ...defaultPlan[0], status: 'done' },
        { ...defaultPlan[1], status: 'done', time: '18:17' },
        { ...defaultPlan[2], status: 'done', time: '18:21' },
        { ...defaultPlan[3], status: 'done', time: '18:37' },
        { ...defaultPlan[4], status: 'done', time: '18:56' }
      ],
      trace: [
        { tool: 'navigation', action: '完成行程', status: 'ready', summary: '18:56 到家，到家电量 17%。' },
        { tool: 'analytics', action: '生成任务总结', status: 'ready', summary: '到校、接人、取餐和回家均已完成。' },
        { tool: 'memory', action: '请求长期记忆授权', status: 'needs_confirmation', summary: '是否记住“工作日先接孩子再取餐”。' }
      ]
    }
  };

  const STATIC_DEMO_STEPS = [
    { scene: 'standby', label: '待机' },
    { scene: 'music', label: '播放音乐' },
    { scene: 'temperature', label: '调节温度', tone: 'success' },
    { scene: 'plan', label: '生成计划' },
    { scene: 'departure', label: '调整时间', tone: 'alert' },
    { scene: 'incident', label: '突发拥堵', tone: 'alert' },
    { scene: 'notify', label: '发送消息', tone: 'alert' },
    { scene: 'payment', label: '停车支付', tone: 'alert' }
  ];

  const MAP_POINTS = {
    company: { key: 'company', x: 160, y: 480, label: '公司', glyph: '司', className: 'company' },
    school: { key: 'school', x: 618, y: 218, label: '小雨学校', glyph: '校', className: 'school' },
    restaurant: { key: 'restaurant', x: 850, y: 208, label: '顺路餐厅', glyph: '餐', className: 'restaurant' },
    home: { key: 'home', x: 926, y: 332, label: '家', glyph: '家', className: 'home' },
    airport: { key: 'airport', x: 910, y: 108, label: '机场', glyph: '机', className: 'airport' },
    station: { key: 'station', x: 876, y: 492, label: '高铁站', glyph: '站', className: 'station' },
    parking: { key: 'parking', x: 748, y: 142, label: '停车区', glyph: 'P', className: 'parking' },
    coffee: { key: 'coffee', x: 720, y: 366, label: '咖啡店', glyph: '咖', className: 'coffee' },
    hospital: { key: 'hospital', x: 392, y: 318, label: '医院', glyph: '医', className: 'hospital' },
    market: { key: 'market', x: 486, y: 120, label: '商超', glyph: '购', className: 'market' },
    detour: { key: 'detour', x: 520, y: 382, label: '替代路线', glyph: '改', className: 'detour' }
  };

  const FALLBACK_ROUTE_POINTS = [
    { x: 160, y: 480 },
    { x: 390, y: 320 },
    { x: 618, y: 218 },
    { x: 760, y: 350 },
    { x: 926, y: 332 },
    { x: 876, y: 492 },
    { x: 486, y: 120 },
    { x: 910, y: 108 }
  ];

  const ROUTE_TOOLS = new Set(['navigation', 'food', 'payment', 'vehicle']);

  const ROUTE_TEXT_STOP_RULES = [
    { pattern: /机场|航班|airport/, point: MAP_POINTS.airport, insert: 'main' },
    { pattern: /高铁|火车|车站|rail|train|station/, point: MAP_POINTS.station, insert: 'main' },
    { pattern: /医院|门诊|急诊|hospital/, point: MAP_POINTS.hospital, insert: 'main' },
    { pattern: /超市|商场|商超|买菜|market|store/, point: MAP_POINTS.market, insert: 'main' },
    { pattern: /咖啡|coffee/, point: MAP_POINTS.coffee, insert: 'before-home' },
    { pattern: /学校|小雨|孩子|接到|接人|school|pickup/, point: MAP_POINTS.school, insert: 'main' },
    { pattern: /餐|晚饭|晚餐|取餐|买饭|吃饭|restaurant|meal/, point: MAP_POINTS.restaurant, insert: 'before-home' },
    { pattern: /推荐停车|停车点|停车区|临停|落客|车库|停车入口|parking/, point: MAP_POINTS.parking, insert: 'after-main' },
    { pattern: /回家|到家|返家|home/, point: MAP_POINTS.home, insert: 'end' }
  ];

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function updateClock() {
    const now = new Date();
    els.clock.textContent = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  function toast(message, duration = 2400) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => els.toast.classList.remove('show'), duration);
  }

  function setTaskWorkbenchVisible(visible) {
    const open = Boolean(visible) && els.body.classList.contains('task-workbench-available');
    els.body.classList.toggle('task-workbench-open', open);
    els.taskWorkbenchToggle.setAttribute('aria-expanded', String(open));
    els.taskWorkbench.setAttribute('aria-hidden', String(!open));
  }

  function setTaskWorkbenchAvailable(available) {
    els.body.classList.toggle('task-workbench-available', Boolean(available));
    if (!available) setTaskWorkbenchVisible(false);
  }

  function markDemoStepActive(sceneName) {
    $$('.demo-step', els.demoSteps).forEach(button => {
      button.classList.toggle('active', button.dataset.scene === sceneName);
    });
  }

  const MUSIC_PLAYLIST = [
    { title: 'City Lights', artist: 'Autolink 驾驶歌单', album: 'A' },
    { title: 'Highway Drive', artist: 'Autolink 驾驶歌单', album: 'H' },
    { title: 'Sunset Boulevard', artist: 'Autolink 驾驶歌单', album: 'S' },
    { title: 'Neon Nights', artist: 'Autolink 驾驶歌单', album: 'N' },
    { title: 'Golden Hour', artist: 'Autolink 驾驶歌单', album: 'G' },
    { title: 'Midnight Cruise', artist: 'Autolink 驾驶歌单', album: 'M' },
    { title: 'Morning Dew', artist: '周杰伦', album: '周' },
    { title: '晴天', artist: '周杰伦', album: '晴' },
    { title: '七里香', artist: '周杰伦', album: '七' },
    { title: 'Dancing Queen', artist: '邓丽君', album: '邓' },
    { title: '月亮代表我的心', artist: '邓丽君', album: '月' },
    { title: '甜蜜蜜', artist: '邓丽君', album: '甜' },
    { title: 'Bohemian Rhapsody', artist: 'Queen', album: 'Q' },
    { title: 'Hotel California', artist: 'Eagles', album: 'E' },
    { title: 'Blinding Lights', artist: 'The Weeknd', album: 'W' }
  ];

  const MUSIC_ARTISTS = [...new Set(MUSIC_PLAYLIST.map(song => song.artist))];

  const musicState = {
    currentIndex: 0,
    playing: false
  };

  function updateMusicDisplay() {
    const song = MUSIC_PLAYLIST[musicState.currentIndex];
    if (!song) return;
    els.musicTitle.textContent = `正在播放 · ${song.title}`;
    els.musicArtist.textContent = song.artist;
    els.albumCenter.textContent = song.album;
  }

  function playMusicByIndex(index) {
    if (!MUSIC_PLAYLIST.length) return;
    musicState.currentIndex = ((index % MUSIC_PLAYLIST.length) + MUSIC_PLAYLIST.length) % MUSIC_PLAYLIST.length;
    musicState.playing = true;
    updateMusicDisplay();
    const song = MUSIC_PLAYLIST[musicState.currentIndex];
    els.assistantMessage.textContent = `正在播放 ${song.artist} 的《${song.title}》，任务流仅在需要时展开查看。`;
    renderTrace([{ tool: 'media', action: 'play_music', status: 'running', summary: `正在播放：${song.artist} - ${song.title}` }]);
  }

  function nextMusic() {
    playMusicByIndex(musicState.currentIndex + 1);
    const song = MUSIC_PLAYLIST[musicState.currentIndex];
    toast(`下一首：${song.artist} - ${song.title}`);
  }

  function prevMusic() {
    playMusicByIndex(musicState.currentIndex - 1);
    const song = MUSIC_PLAYLIST[musicState.currentIndex];
    toast(`上一首：${song.artist} - ${song.title}`);
  }

  function playArtistSongs(artistName) {
    const normalizedArtist = artistName.toLowerCase().trim();
    const artistSongs = MUSIC_PLAYLIST.filter(song => song.artist.toLowerCase().includes(normalizedArtist));
    if (artistSongs.length > 0) {
      const firstIndex = MUSIC_PLAYLIST.findIndex(song => song.artist.toLowerCase().includes(normalizedArtist));
      playMusicByIndex(firstIndex >= 0 ? firstIndex : 0);
      toast(`已切换到 ${artistSongs[0].artist} 的歌单`);
    } else {
      const displayName = artistName.trim().replace(/^./, c => c.toUpperCase());
      const generatedSong = { title: `${displayName}精选`, artist: displayName, album: displayName[0] || '♪' };
      MUSIC_PLAYLIST.push(generatedSong);
      playMusicByIndex(MUSIC_PLAYLIST.length - 1);
      toast(`正在播放 ${displayName} 的音乐`);
    }
  }

  function stopBackgroundMusic({ quiet = false } = {}) {
    musicState.playing = false;
    state.backgroundMusic = false;
    els.backgroundTaskCard.classList.remove('show');
    els.backgroundTaskCard.setAttribute('aria-hidden', 'true');
    if (state.scene === 'music') {
      state.scene = 'standby';
      setTaskWorkbenchAvailable(false);
      setTaskWorkbenchVisible(false);
      markDemoStepActive('standby');
    }
    if (!quiet) toast('音乐已停止，后台任务卡已收起');
  }

  function showBackgroundMusic({ artist, index } = {}) {
    state.backgroundMusic = true;
    state.scene = 'music';

    if (artist) {
      playArtistSongs(artist);
    } else if (typeof index === 'number') {
      playMusicByIndex(index);
    } else if (!musicState.playing) {
      playMusicByIndex(0);
    } else {
      updateMusicDisplay();
    }

    const currentSong = MUSIC_PLAYLIST[musicState.currentIndex];
    els.assistantMessage.textContent = currentSong
      ? `正在播放 ${currentSong.artist} 的《${currentSong.title}》，任务流仅在需要时展开查看。`
      : '音乐播放已交由媒体能力持续执行；任务流仅在需要时展开查看。';
    renderTasks([{ id: 'media', title: '持续播放驾驶歌单', subtitle: '后台执行，不阻挡导航和临时车控', time: '进行中', status: 'active', tool: 'media', requires_confirmation: false }]);
    const traceSummary = currentSong
      ? `正在播放：${currentSong.artist} - ${currentSong.title}`
      : '持续播放 Autolink 驾驶歌单。';
    renderTrace([{ tool: 'media', action: 'play_music', status: 'running', summary: traceSummary }]);
    setTaskWorkbenchAvailable(true);
    setTaskWorkbenchVisible(false);
    els.backgroundTaskCard.setAttribute('aria-hidden', 'false');
    void els.backgroundTaskCard.offsetWidth;
    els.backgroundTaskCard.classList.add('show');
    renderStaticDemoSteps('music');
    if (!artist && typeof index !== 'number') {
      toast('音乐已在后台持续播放');
    }
  }

  function finishQuickTask() {
    clearTimeout(state.quickTaskTimer);
    clearTimeout(state.quickDismissTimer);
    els.quickTaskCard.classList.remove('show', 'dismissing');
    els.quickTaskCard.setAttribute('aria-hidden', 'true');
    els.body.classList.remove('quick-task-active');
    markDemoStepActive(state.backgroundMusic ? 'music' : state.scene);
  }

  function showTemperatureTask(value = 22) {
    const temperature = Math.min(30, Math.max(16, Number(value) || 22));
    clearTimeout(state.quickTaskTimer);
    clearTimeout(state.quickDismissTimer);
    els.temperatureValue.textContent = `${temperature}°C`;
    els.quickTaskCard.classList.remove('show', 'dismissing');
    els.quickTaskCard.setAttribute('aria-hidden', 'false');
    els.body.classList.add('quick-task-active');
    // Restart the checkmark and two-second progress animations on repeated demos.
    void els.quickTaskCard.offsetWidth;
    els.quickTaskCard.classList.add('show');
    renderStaticDemoSteps('temperature');
    state.quickTaskTimer = setTimeout(() => {
      els.quickTaskCard.classList.add('dismissing');
    }, 1700);
    state.quickDismissTimer = setTimeout(finishQuickTask, 2050);
  }

  function handleFrontEndDemoTask(message) {
    const text = String(message || '').trim();
    if (/(支付|付款).{0,10}(订单|晚餐|餐费|\d+\s*元)|(订单|晚餐|餐费).{0,10}(支付|付款)/.test(text)) {
      renderScene('payment', true);
      setTimeout(() => handlePrimary(), 120);
      return true;
    }
    if (/调整.{0,6}出发时间|出发时间.{0,6}(调整|修改)|早点出发|晚点出发/.test(text)) {
      openConfirm({
        icon: '◷',
        kicker: '出发时间建议',
        title: '将出发时间调整为 07:10？',
        text: '按当前路况，07:10 出发可预留 20 分钟安检与拥堵缓冲。确认后会更新导航提醒。',
        confirmText: '调整为 07:10',
        onConfirm: () => toast('出发时间已调整，提醒将在 06:55 发出')
      });
      return true;
    }
    if (/(下一首|下首|next|跳过).{0,4}(音乐|歌)?|^(切歌|换歌|下一曲)$/.test(text)) {
      if (!state.backgroundMusic) {
        showBackgroundMusic();
      } else {
        nextMusic();
      }
      return true;
    }
    if (/(上一首|上首|prev|回退).{0,4}(音乐|歌)?|^(上一曲|前一首)$/.test(text)) {
      if (!state.backgroundMusic) {
        showBackgroundMusic();
      } else {
        prevMusic();
      }
      return true;
    }
    if (/(?:播放|放|来点|听|放点|播)(?:.{0,8}?)(?:的)?(?:音乐|歌|歌曲)/.test(text)) {
      const artistMatch = text.match(/(?:播放|放|来点|听|放点|播)\s*(.+?)\s*(?:的)?\s*(?:音乐|歌|歌曲)/i);
      if (artistMatch && artistMatch[1] && !/^(一|一下|个|点|首|些|音乐|歌|歌曲)$/.test(artistMatch[1].trim())) {
        showBackgroundMusic({ artist: artistMatch[1].trim() });
      } else {
        showBackgroundMusic();
      }
      return true;
    }
    if (/(播放|放点|来点|听).{0,8}(音乐|歌)|^(音乐|放歌)$/.test(text)) {
      showBackgroundMusic();
      return true;
    }
    if (/(温度|空调|冷气|暖气|车内).{0,12}(?:调|设|到|为)?/.test(text)) {
      const match = text.match(/(1[6-9]|2\d|30)\s*(?:度|°|℃|c)?/i);
      showTemperatureTask(match ? Number(match[1]) : 22);
      return true;
    }
    return false;
  }

  function shortLabel(value, fallback = '任务') {
    const compact = String(value || fallback).replace(/\s+/g, '');
    return compact.length > 7 ? `${compact.slice(0, 7)}…` : compact;
  }

  function cleanDestinationLabel(value = '') {
    return String(value || '')
      .replace(/\s+/g, '')
      .replace(/^(?:我想|想|我要|请|帮我|给我|导航前往|导航到|导航|前往|到达|抵达|去|到|目的地(?:是|为|[:：])?|附近|最近的|destination|stop|poi)+/i, '')
      .replace(/(?:喝一?杯?奶茶|喝杯奶茶|喝奶茶|买一?杯?奶茶|买杯奶茶|买奶茶|点一?杯?奶茶|点杯奶茶|喝一?杯?咖啡|喝杯咖啡|喝咖啡|买一?杯?咖啡|买杯咖啡|买咖啡|吃个?饭|用餐|吃饭|办事|逛逛|看看|休息一下|路线|导航|停车|入口|提醒|附近)+$/g, '')
      .replace(/^(?:一个|一家|一间)/, '')
      .replace(/店店$/, '店');
  }

  function stopKey(value, fallback = 'destination') {
    return cleanDestinationLabel(value || fallback)
      .replace(/\s+/g, '')
      .replace(/[^\u4e00-\u9fa5a-zA-Z0-9_-]/g, '')
      .slice(0, 24) || fallback;
  }

  function routePointSignature(point = {}) {
    return stopKey(point.label || point.key || 'destination');
  }

  function isSameRoutePoint(first = {}, second = {}) {
    return first.key === second.key || routePointSignature(first) === routePointSignature(second);
  }

  function getPlanActiveIndex(plan = []) {
    const safePlan = Array.isArray(plan) ? plan : [];
    if (!safePlan.length) return 0;
    const activeIndex = safePlan.findIndex(item => item.status === 'active' || item.status === 'blocked');
    if (activeIndex >= 0) return activeIndex;
    const nextIndex = safePlan.findIndex(item => item.status !== 'done');
    return nextIndex >= 0 ? nextIndex : safePlan.length - 1;
  }

  function planWithProgress(plan = [], activeIndex = 0) {
    const safePlan = Array.isArray(plan) && plan.length ? plan : defaultPlan;
    const boundedIndex = Math.min(Math.max(activeIndex, 0), safePlan.length - 1);
    return safePlan.map((item, index) => ({
      ...item,
      status: index < boundedIndex ? 'done' : index === boundedIndex ? (item.status === 'blocked' ? 'blocked' : 'active') : 'pending'
    }));
  }

  function getItemSearchText(item = {}) {
    return `${item.id || ''} ${item.title || ''} ${item.subtitle || ''} ${item.tool || ''}`.toLowerCase();
  }

  function inferKnownStopFromText(text = '', index = 0) {
    if (/家.*出发|从家|home/.test(text)) return MAP_POINTS.home;
    if (/公司|办公室|当前位置|出发|start|current/.test(text)) return MAP_POINTS.company;
    if (/机场|航班|airport/.test(text)) return MAP_POINTS.airport;
    if (/高铁|火车|车站|rail|train|station/.test(text)) return MAP_POINTS.station;
    if (/医院|门诊|急诊|hospital/.test(text)) return MAP_POINTS.hospital;
    if (/超市|商场|商超|买菜|market|store/.test(text)) return MAP_POINTS.market;
    if (/咖啡|coffee/.test(text)) return MAP_POINTS.coffee;
    if (/学校|小雨|孩子|接到|接人|school|pickup/.test(text)) return MAP_POINTS.school;
    if (/餐|晚饭|晚餐|取餐|买饭|吃饭|restaurant|meal/.test(text)) return MAP_POINTS.restaurant;
    if (/推荐停车|停车点|停车区|临停|落客|车库|停车入口|parking/.test(text)) return MAP_POINTS.parking;
    if (/回家|到家|返家|家$/.test(text)) return MAP_POINTS.home;
    if (index === 0) return MAP_POINTS.company;
    return null;
  }

  function inferStopFromItem(item = {}, index = 0) {
    return inferKnownStopFromText(getItemSearchText(item), index);
  }

  function extractGenericDestination(text = '') {
    const normalized = String(text || '').replace(/\s+/g, '');
    const patterns = [
      /(?:导航|前往|去|到达|抵达)([^，。；、,.]{2,12})(?:并|后|然后|，|。|；|,|\.|$)/,
      /目的地(?:是|为|[:：])?([^，。；、,.]{2,12})(?:并|后|然后|，|。|；|,|\.|$)/
    ];
    for (const pattern of patterns) {
      const match = normalized.match(pattern);
      if (!match) continue;
      const label = cleanDestinationLabel(match[1]);
      if (label && !inferKnownStopFromText(label, 1) && !/任务|计划|时间|消息|家人|当前/.test(label)) {
        return label.slice(0, 8);
      }
    }
    return '';
  }

  function createNamedStop(label, index = 1) {
    const point = FALLBACK_ROUTE_POINTS[Math.min(Math.max(index, 1), FALLBACK_ROUTE_POINTS.length - 1)];
    const cleanLabel = cleanDestinationLabel(label) || '目的地';
    return {
      key: `named-${stopKey(cleanLabel)}`,
      x: point.x,
      y: point.y,
      label: shortLabel(cleanLabel, '目的地'),
      glyph: cleanLabel?.[0] || '目',
      className: 'generated'
    };
  }

  function isRouteRelevantItem(item = {}, index = 0) {
    const text = getItemSearchText(item);
    return index === 0 || ROUTE_TOOLS.has(item.tool) || /导航|前往|到达|去|回|取|接|送|停靠|绕行|路线/.test(text);
  }

  function createFallbackStop(item = {}, index = 0) {
    const point = FALLBACK_ROUTE_POINTS[Math.min(index, FALLBACK_ROUTE_POINTS.length - 1)];
    return {
      key: `generated-${index}-${shortLabel(item.id || item.title, 'stop')}`,
      x: point.x,
      y: point.y,
      label: shortLabel(item.title || `步骤 ${index + 1}`),
      glyph: item.tool === 'navigation' ? '导' : String(index + 1),
      className: 'generated'
    };
  }

  function insertRoutePoint(points, point, index = 1) {
    if (points.some(item => isSameRoutePoint(item, point))) return;
    points.splice(Math.min(Math.max(index, 0), points.length), 0, { ...point, planIndex: -1 });
  }

  function insertSemanticStop(points, point, mode = 'main') {
    if (!point || points.some(item => isSameRoutePoint(item, point))) return;
    const homeIndex = points.findIndex(item => item.key === 'home');
    const firstMainIndex = points.findIndex(item => !['company', 'home'].includes(item.key));
    if (mode === 'end') {
      insertRoutePoint(points, point, points.length);
    } else if (mode === 'before-home') {
      insertRoutePoint(points, point, homeIndex >= 0 ? homeIndex : points.length);
    } else if (mode === 'after-main') {
      insertRoutePoint(points, point, firstMainIndex >= 0 ? firstMainIndex + 1 : (homeIndex >= 0 ? homeIndex : points.length));
    } else {
      insertRoutePoint(points, point, homeIndex >= 0 ? homeIndex : Math.max(1, points.length));
    }
  }

  function shouldSuppressStop(point, routeText = '') {
    if (point?.key === 'restaurant') {
      return /不买饭|不用买饭|不取餐|取消取餐|取消晚餐|取消.*餐|移除.*餐|暂停.*餐|直接回家/.test(routeText);
    }
    if (point?.key === 'coffee') {
      return /不买咖啡|不喝咖啡|取消咖啡|取消.*咖啡|移除.*咖啡|直接回家/.test(routeText);
    }
    return false;
  }

  function applyRouteTextHints(points, routeText = '') {
    ROUTE_TEXT_STOP_RULES.forEach(rule => {
      if (shouldSuppressStop(rule.point, routeText)) return;
      if (rule.pattern.test(routeText)) insertSemanticStop(points, rule.point, rule.insert);
    });
    const genericDestination = extractGenericDestination(routeText);
    if (genericDestination) {
      insertSemanticStop(points, createNamedStop(genericDestination, points.length), 'main');
    }
  }

  function applyMapHints(points, hints = [], routeText = '') {
    if (!Array.isArray(hints)) return;
    hints.slice(0, 8).forEach((hint, index) => {
      const label = typeof hint === 'string' ? hint : `${hint?.type || ''} ${hint?.label || ''}`;
      const knownPoint = inferKnownStopFromText(label, index + 1);
      const hintLabel = typeof hint === 'string' ? hint : hint?.label;
      const point = knownPoint || (hintLabel ? createNamedStop(hintLabel, index + 1) : null);
      if (!point) return;
      if (shouldSuppressStop(point, routeText)) return;
      const type = typeof hint === 'object' ? String(hint.type || '') : '';
      const mode = /home/.test(type) ? 'end' : /parking/.test(type) ? 'after-main' : 'main';
      insertSemanticStop(points, point, mode);
    });
  }

  function buildRouteModel(plan = [], data = {}) {
    const safePlan = Array.isArray(plan) && plan.length ? plan : defaultPlan;
    const routeText = `${data.user_message || ''} ${data.goal || ''} ${data.assistant_message || ''} ${data.ui?.headline || ''} ${data.ui?.subheadline || ''}`;
    const points = [];
    const indexToPoint = {};

    const addPoint = (point, planIndex) => {
      if (!point) return;
      const existing = points.find(item => isSameRoutePoint(item, point));
      if (existing) {
        indexToPoint[planIndex] = existing;
        return;
      }
      const nextPoint = { ...point, planIndex };
      points.push(nextPoint);
      indexToPoint[planIndex] = nextPoint;
    };

    safePlan.forEach((item, index) => {
      const inferred = inferStopFromItem(item, index);
      const genericDestination = extractGenericDestination(`${item?.title || ''}，${item?.subtitle || ''}`);
      if (genericDestination) addPoint(createNamedStop(genericDestination, index), index);
      else if (inferred) addPoint(inferred, index);
      else if (isRouteRelevantItem(item, index)) addPoint(createFallbackStop(item, index), index);
    });

    if (!points.length) {
      points.push({ ...MAP_POINTS.company, planIndex: -1 }, { ...MAP_POINTS.home, planIndex: -1 });
    }
    if (!['company', 'home'].includes(points[0].key)) {
      points.unshift({ ...MAP_POINTS.company, planIndex: -1 });
    }
    applyRouteTextHints(points, routeText);
    applyMapHints(points, data.map_hints || data.mapHints || data.route_points || data.routePoints, routeText);
    if ((data.intent === 'route_change' || /拥堵|封路|替代路线|改道/.test(routeText)) && !points.some(point => point.key === 'detour')) {
      insertRoutePoint(points, MAP_POINTS.detour, 1);
    }
    if (points.length === 1) {
      points.push(points[0].key === 'home' ? { ...MAP_POINTS.company, planIndex: -1 } : { ...MAP_POINTS.home, planIndex: -1 });
    }

    return { points, indexToPoint };
  }

  function buildRoutePath(points = []) {
    const safePoints = points.length >= 2 ? points : [{ ...MAP_POINTS.company }, { ...MAP_POINTS.home }];
    const round = value => Math.round(value * 10) / 10;
    let d = `M${round(safePoints[0].x)} ${round(safePoints[0].y)}`;
    for (let index = 1; index < safePoints.length; index += 1) {
      const previous = safePoints[index - 1];
      const current = safePoints[index];
      const dx = (current.x - previous.x) * 0.45;
      const wave = (index % 2 === 0 ? 1 : -1) * Math.min(72, Math.max(32, Math.abs(current.y - previous.y) * 0.28 + 24));
      d += ` C${round(previous.x + dx)} ${round(previous.y + wave)} ${round(current.x - dx)} ${round(current.y - wave)} ${round(current.x)} ${round(current.y)}`;
    }
    return d;
  }

  function interpolatePoint(start, end, progress) {
    return {
      x: start.x + (end.x - start.x) * progress,
      y: start.y + (end.y - start.y) * progress
    };
  }

  function getCarPointForStep(routeModel, plan = [], activeIndex = 0) {
    const points = routeModel.points || [];
    const item = plan[activeIndex] || {};
    const directPoint = routeModel.indexToPoint?.[activeIndex];
    if (!directPoint) return points[Math.min(activeIndex, points.length - 1)] || MAP_POINTS.company;
    const routePointIndex = points.findIndex(point => point.key === directPoint.key);
    if (item.status === 'active' && item.tool === 'navigation' && routePointIndex > 0) {
      return interpolatePoint(points[routePointIndex - 1], directPoint, 0.58);
    }
    return directPoint;
  }

  function ensureDynamicNodeGroup() {
    $$('.place-node:not(.dynamic-place-node)').forEach(node => { node.style.display = 'none'; });
    let group = $('#dynamicPlaceNodes');
    if (!group && els.carMarker?.parentNode) {
      group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      group.setAttribute('id', 'dynamicPlaceNodes');
      els.carMarker.parentNode.insertBefore(group, els.carMarker);
    }
    return group;
  }

  function renderStandbyMap() {
    const path = 'M160 480 C212 448 278 448 330 480';
    const standbyPoint = { key: 'standby', x: 160, y: 480, label: '待机', glyph: '待', className: 'standby' };
    els.routeShadow?.setAttribute('d', path);
    els.routeMain?.setAttribute('d', path);
    const group = ensureDynamicNodeGroup();
    if (group) {
      group.innerHTML = `
        <g class="place-node dynamic-place-node standby" transform="translate(${standbyPoint.x} ${standbyPoint.y})">
          <circle r="23" /><text y="6">${standbyPoint.glyph}</text>
          <foreignObject x="-40" y="31" width="80" height="28"><div class="node-label">${standbyPoint.label}</div></foreignObject>
        </g>`;
    }
    els.carMarker?.setAttribute('transform', 'translate(160 480)');
    state.currentRouteModel = { points: [standbyPoint], indexToPoint: {} };
  }

  function renderMapFromPlan(plan = [], data = {}, activeIndex = 0) {
    const routeModel = buildRouteModel(plan, data);
    const path = buildRoutePath(routeModel.points);
    els.routeShadow?.setAttribute('d', path);
    els.routeMain?.setAttribute('d', path);

    const group = ensureDynamicNodeGroup();
    if (group) {
      group.innerHTML = routeModel.points.map(point => `
        <g class="place-node dynamic-place-node ${escapeHtml(point.className || 'generated')}" transform="translate(${point.x} ${point.y})">
          <circle r="23" /><text y="6">${escapeHtml(point.glyph || '•')}</text>
          <foreignObject x="-52" y="31" width="104" height="28"><div class="node-label">${escapeHtml(point.label || '任务点')}</div></foreignObject>
        </g>`).join('');
    }

    const carPoint = getCarPointForStep(routeModel, plan, activeIndex);
    els.carMarker?.setAttribute('transform', `translate(${Math.round(carPoint.x)} ${Math.round(carPoint.y)})`);
    state.currentRouteModel = routeModel;
    return routeModel;
  }

  function getStepIcon(item = {}, intent = '') {
    if (item.status === 'done') return '✓';
    if (item.status === 'blocked') return '!';
    if (intent === 'route_change') return '↱';
    const iconMap = {
      navigation: '↗',
      calendar: '日',
      message: '✉',
      food: '餐',
      payment: '¥',
      vehicle: '电',
      none: '•'
    };
    return iconMap[item.tool] || '•';
  }

  function renderJourneyFromData(data = {}, activeIndex = 0) {
    const plan = Array.isArray(data.plan) && data.plan.length ? data.plan : defaultPlan;
    const boundedIndex = Math.min(Math.max(activeIndex, 0), plan.length - 1);
    const item = plan[boundedIndex] || {};
    const level = ['low', 'medium', 'high'].includes(data.risk?.level) ? data.risk.level : 'low';
    const needsConfirmation = item.requires_confirmation || item.status === 'blocked' || data.intent === 'route_change';
    renderMapFromPlan(plan, data, boundedIndex);

    els.navEyebrow.textContent = data.intent === 'route_change'
      ? '路线变化 · 需要确认'
      : `${needsConfirmation ? '等待确认' : item.status === 'done' ? '已完成' : '下一步'} · ${item.time || '--:--'}`;
    els.navTitle.textContent = data.intent === 'route_change'
      ? (data.ui?.headline || item.title || '切换替代路线')
      : (item.title || data.goal || '新的出行目标');
    els.navSubtitle.textContent = item.subtitle || data.ui?.subheadline || '任务流已生成';
    els.turnIcon.textContent = getStepIcon(item, data.intent);
    els.tripBadgeText.textContent = needsConfirmation ? '等待确认' : level === 'high' ? '高风险' : level === 'medium' ? '需留意' : '计划已更新';
    els.tripBadge.className = `trip-badge ${needsConfirmation || level === 'high' ? 'danger' : level === 'medium' ? 'warning' : ''}`.trim();
    state.activePlanIndex = boundedIndex;
  }

  function renderStaticDemoSteps(activeScene = 'plan') {
    state.demoMode = 'static';
    els.demoSteps.style.setProperty('--demo-step-count', STATIC_DEMO_STEPS.length);
    els.demoSteps.innerHTML = STATIC_DEMO_STEPS.map((step, index) => `
      <button class="demo-step ${step.scene === activeScene ? 'active' : ''} ${step.tone || ''}" data-scene="${escapeHtml(step.scene)}" type="button">
        <b>${String(index + 1).padStart(2, '0')}</b><span>${escapeHtml(step.label)}</span>
      </button>`).join('');
  }

  function renderDemoStepsFromPlan(plan = [], activeIndex = 0) {
    const safePlan = Array.isArray(plan) && plan.length ? plan : defaultPlan;
    const boundedIndex = Math.min(Math.max(activeIndex, 0), safePlan.length - 1);
    state.demoMode = 'agent';
    els.demoSteps.style.setProperty('--demo-step-count', Math.min(Math.max(safePlan.length, 2), 8));
    els.demoSteps.innerHTML = safePlan.map((item, index) => {
      const tone = item.status === 'done' ? 'success' : item.requires_confirmation || item.status === 'blocked' ? 'alert' : '';
      return `
        <button class="demo-step ${index === boundedIndex ? 'active' : ''} ${tone}" data-plan-index="${index}" type="button" title="${escapeHtml(item.title)}">
          <b>${String(index + 1).padStart(2, '0')}</b><span>${escapeHtml(shortLabel(item.title, `步骤${index + 1}`))}</span>
        </button>`;
    }).join('');
  }

  function renderPlanStep(index, { promptConfirmation = true } = {}) {
    const data = state.currentAgentData;
    const plan = Array.isArray(data?.plan) && data.plan.length ? data.plan : null;
    if (!plan) return;
    const boundedIndex = Math.min(Math.max(Number(index) || 0, 0), plan.length - 1);
    const steppedPlan = planWithProgress(plan, boundedIndex);
    state.currentAgentData = { ...data, plan: steppedPlan };
    state.demoMode = 'agent';
    state.scene = data.intent === 'route_change'
      ? 'incident'
      : data.intent === 'notify' || data.intent === 'cancel_meal'
        ? data.intent
        : 'agent-plan';
    renderTasks(steppedPlan);
    renderJourneyFromData(state.currentAgentData, boundedIndex);
    renderDemoStepsFromPlan(steppedPlan, boundedIndex);
    toast(`演示步骤 ${boundedIndex + 1}：${steppedPlan[boundedIndex].title}`);
    if (promptConfirmation && steppedPlan[boundedIndex].requires_confirmation) {
      setTimeout(() => handlePrimary(), 120);
    }
  }

  function advanceAgentPlan(step = 1, { promptConfirmation = true } = {}) {
    const plan = Array.isArray(state.currentAgentData?.plan) ? state.currentAgentData.plan : [];
    if (!plan.length) return false;
    const nextIndex = Math.min(state.activePlanIndex + step, plan.length - 1);
    renderPlanStep(nextIndex, { promptConfirmation });
    return true;
  }

  function setLoading(loading) {
    els.sendButton.disabled = loading;
    els.sendButton.innerHTML = loading ? 'Agent 规划中…' : '生成任务流 <span>→</span>';
    els.assistantCard.classList.toggle('loading', loading);
    els.agentStatus.classList.toggle('loading', loading);
    if (loading) {
      els.assistantMessage.textContent = '正在理解目标、检查时间约束并组织后台能力…';
    }
  }

  function renderProvider(provider, model, warning = '') {
    state.provider = provider;
    state.model = model;
    els.agentStatus.classList.toggle('remote', provider === 'openrouter');
    els.traceProvider.textContent = provider === 'openrouter' ? 'OPENROUTER' : 'LOCAL';
    els.traceModel.textContent = model;
    if (provider === 'openrouter') {
      els.providerLabel.textContent = 'Autolink 云端 Agent';
      els.modelLabel.textContent = model;
    } else {
      els.providerLabel.textContent = 'Autolink 本地 Agent';
      els.modelLabel.textContent = warning ? '远程失败，已自动兜底' : '无需密钥，可完整演示';
    }
    if (warning) toast(warning, 4200);
  }

  function renderConstraints(constraints = []) {
    const items = constraints.length ? constraints : ['安全优先', '敏感操作需确认'];
    els.constraintRow.innerHTML = items.slice(0, 6).map(item => `<span>${escapeHtml(item)}</span>`).join('');
  }

  function renderRisk(risk = {}) {
    const level = ['low', 'medium', 'high'].includes(risk.level) ? risk.level : 'low';
    const labelMap = { low: '安全等级 · 低', medium: '安全等级 · 中', high: '安全等级 · 高' };
    const iconMap = { low: '✓', medium: '!', high: '!' };
    els.riskCard.className = `risk-card risk-${level}`;
    $('.risk-icon', els.riskCard).textContent = iconMap[level];
    els.riskLabel.textContent = labelMap[level];
    els.riskReason.textContent = risk.reason || '当前没有需要立即处理的高风险操作';
  }

  function renderTasks(plan = []) {
    const safePlan = Array.isArray(plan) && plan.length ? plan : defaultPlan;
    els.taskList.style.setProperty('--task-count', safePlan.length);
    const activeIndex = Math.max(0, safePlan.findIndex(item => item.status === 'active'));
    const doneCount = safePlan.filter(item => item.status === 'done').length;
    els.taskProgress.textContent = `${Math.min(activeIndex + 1, safePlan.length)} / ${safePlan.length} 进行中`;
    if (doneCount === safePlan.length) els.taskProgress.textContent = `${doneCount} / ${safePlan.length} 已完成`;
    els.taskWorkbenchCount.textContent = String(safePlan.length);

    els.taskList.innerHTML = safePlan.map(item => {
      const status = ['active', 'done', 'blocked'].includes(item.status) ? item.status : '';
      const tool = TOOL_LABELS[item.tool] || item.tool || '任务';
      return `
        <article class="task-item ${status}" data-task-id="${escapeHtml(item.id)}">
          <span class="task-node"></span>
          <div>
            <div class="task-item-title">
              <strong>${escapeHtml(item.title)}</strong>
              <span class="tool-chip">${escapeHtml(tool)}</span>
              ${item.requires_confirmation ? '<span class="confirm-chip">需确认</span>' : ''}
            </div>
            <p>${escapeHtml(item.subtitle)}</p>
          </div>
          <time class="task-time">${escapeHtml(item.time)}</time>
        </article>`;
    }).join('');
  }

  function renderTrace(toolCalls = []) {
    const calls = Array.isArray(toolCalls) && toolCalls.length ? toolCalls : [{ tool: 'agent', action: '理解用户目标', status: 'ready', summary: '已生成安全任务流。' }];
    state.toolCalls = calls;
    els.traceList.innerHTML = calls.map(call => `
      <div class="trace-item">
        <strong>${escapeHtml(TOOL_LABELS[call.tool] || call.tool || 'Agent')} · ${escapeHtml(call.action || '处理任务')}</strong>
        <p>${escapeHtml(call.summary || '已完成')}</p>
        <span class="trace-status">${escapeHtml(call.status || 'ready')}</span>
      </div>`).join('');
  }

  function renderScene(name, silent = false) {
    const scene = scenes[name];
    if (!scene) return;
    state.scene = name;
    state.driving = scene.driving;
    setTaskWorkbenchAvailable(name !== 'standby' || state.backgroundMusic);
    if (name === 'standby') setTaskWorkbenchVisible(false);
    els.body.classList.toggle('driving', scene.driving);
    els.body.classList.toggle('standby', name === 'standby');
    els.speedValue.textContent = scene.speed;
    els.batteryValue.textContent = scene.battery;
    els.headline.textContent = scene.headline;
    els.subheadline.textContent = scene.subheadline;
    els.assistantMessage.textContent = scene.assistant;
    renderConstraints(scene.constraints);
    renderRisk({ level: scene.risk[0], reason: scene.risk[2] });
    renderTasks(scene.plan);
    renderTrace(scene.trace);
    els.navEyebrow.textContent = scene.nav[0];
    els.navTitle.textContent = scene.nav[1];
    els.navSubtitle.textContent = scene.nav[2];
    els.turnIcon.textContent = scene.nav[3];
    els.tripBadgeText.textContent = scene.badge[0];
    els.tripBadge.className = `trip-badge ${scene.badge[1] === 'normal' ? '' : scene.badge[1]}`.trim();
    els.primaryActionText.textContent = scene.primary;
    els.secondaryAction.textContent = scene.secondary;
    const sceneData = {
      assistant_message: scene.assistant,
      goal: scene.headline,
      constraints: scene.constraints,
      intent: name === 'incident' ? 'route_change' : 'plan',
      plan: scene.plan,
      ui: { mode: scene.driving ? 'driving' : 'parked', headline: scene.headline, subheadline: scene.subheadline, primary_action: scene.primary, secondary_action: scene.secondary },
      risk: { level: scene.risk[0], reason: scene.risk[2] },
      tool_calls: scene.trace
    };
    state.currentAgentData = sceneData;
    state.activePlanIndex = getPlanActiveIndex(scene.plan);
    if (name === 'standby') {
      renderStandbyMap();
    } else {
      renderMapFromPlan(scene.plan, sceneData, state.activePlanIndex);
      els.carMarker.setAttribute('transform', scene.marker);
    }
    renderStaticDemoSteps(name);
    if (!silent) toast(`已进入：${scene.headline}`);
  }

  function renderAgentData(data) {
    if (!data || typeof data !== 'object') return;
    state.currentAgentData = data;
    state.demoMode = 'agent';
    setTaskWorkbenchAvailable(true);
    els.headline.textContent = data.ui?.headline || data.goal || '新的出行任务';
    els.subheadline.textContent = data.ui?.subheadline || 'Agent 已生成任务流';
    els.assistantMessage.textContent = data.assistant_message || '任务流已生成。';
    renderConstraints(data.constraints || []);
    renderRisk(data.risk || {});
    const plan = Array.isArray(data.plan) && data.plan.length ? data.plan : defaultPlan;
    const activeIndex = getPlanActiveIndex(plan);
    renderTasks(plan);
    renderTrace(data.tool_calls || []);
    els.primaryActionText.textContent = data.ui?.primary_action || '确认执行';
    els.secondaryAction.textContent = data.ui?.secondary_action || '调整计划';
    state.driving = data.ui?.mode === 'driving';
    els.body.classList.toggle('driving', state.driving);
    els.body.classList.remove('standby');

    const intent = data.intent || 'plan';
    if (intent === 'route_change') {
      state.scene = 'incident';
    } else if (intent === 'notify') {
      state.scene = 'notify';
    } else if (intent === 'cancel_meal') {
      state.scene = 'cancel_meal';
    } else {
      state.scene = 'agent-plan';
    }
    renderJourneyFromData(data, activeIndex);
    renderDemoStepsFromPlan(plan, activeIndex);
    if (['notify', 'cancel_meal'].includes(intent)) {
      setTimeout(() => handlePrimary(), 120);
    } else if (plan[activeIndex]?.requires_confirmation) {
      setTimeout(() => handlePrimary(), 120);
    }
  }

  function clientLocalAgent(message) {
    const text = String(message || '').trim();
    const makeFromScene = (sceneName, intent = 'plan') => {
      const scene = scenes[sceneName];
      return {
        assistant_message: scene.assistant,
        goal: scene.headline,
        constraints: scene.constraints,
        intent,
        plan: scene.plan,
        ui: {
          mode: scene.driving ? 'driving' : 'parked',
          headline: scene.headline,
          subheadline: scene.subheadline,
          primary_action: scene.primary,
          secondary_action: scene.secondary
        },
        risk: { level: scene.risk[0], reason: scene.risk[2] },
        tool_calls: scene.trace
      };
    };

    if (/[堵车事故封路迟到]/.test(text)) return makeFromScene('incident', 'route_change');
    if (/(通知|告诉|发消息)/.test(text)) {
      const data = makeFromScene(state.driving ? 'drive' : 'plan', 'notify');
      data.assistant_message = '预计到达消息已经生成。发送属于对外操作，需要你确认。';
      data.goal = '通知家人当前行程进度';
      data.ui.headline = '预计到达消息已准备好';
      data.ui.subheadline = '“预计 18:12 到学校东门。”';
      data.ui.primary_action = '确认发送';
      data.ui.secondary_action = '暂不发送';
      data.risk = { level: 'medium', reason: '对外发送消息需要用户确认' };
      data.tool_calls = [{ tool: 'message', action: 'send_eta', status: 'needs_confirmation', summary: '向家人发送预计到达时间' }];
      return data;
    }
    if (/(不买饭|取消晚餐|不用买饭|不取餐|取消取餐)/.test(text)) {
      const data = makeFromScene('plan', 'cancel_meal');
      data.assistant_message = '晚餐任务已从计划中移除，接到小雨后将直接回家。';
      data.goal = '接到小雨后直接回家';
      data.plan = defaultPlan.filter(item => item.id !== 'meal').map(item => ({ ...item }));
      data.plan[data.plan.length - 1].time = '18:43';
      data.plan[data.plan.length - 1].subtitle = '取消取餐后预计提前 12 分钟到家';
      data.ui.headline = '晚餐任务已暂停';
      data.ui.subheadline = '预计 18:43 到家';
      data.ui.primary_action = '确认新计划';
      data.ui.secondary_action = '恢复取餐';
      data.risk = { level: 'low', reason: '任务调整可随时撤销' };
      data.tool_calls = [{ tool: 'food', action: 'remove_stop', status: 'ready', summary: '从行程中移除取餐点' }];
      return data;
    }
    if (/奶茶/.test(text)) {
      return {
        assistant_message: '我已把前往奶茶店的导航、到店停靠和停车后确认整理成任务流。',
        goal: '前往奶茶店喝杯奶茶',
        constraints: ['驾驶中不点单', '支付停车后确认', '路线变化需二次确认'],
        intent: 'plan',
        plan: [
          { id: 'start', title: '从当前位置出发', subtitle: '已读取车辆位置与电量', time: '现在', status: 'active', tool: 'navigation', requires_confirmation: false },
          { id: 'route', title: '导航前往奶茶店', subtitle: '门店停靠和返回路线已准备', time: '18:18', status: 'pending', tool: 'navigation', requires_confirmation: false },
          { id: 'arrive', title: '到达奶茶店', subtitle: '点单和支付需停车后确认', time: '18:20', status: 'pending', tool: 'food', requires_confirmation: true }
        ],
        ui: { mode: 'parked', headline: '奶茶店出行工作台', subheadline: '路线和到店确认已合并', primary_action: '按计划出发', secondary_action: '更换门店' },
        risk: { level: 'medium', reason: '点单和支付需要停车后确认' },
        map_hints: [{ type: 'destination', label: '奶茶店' }],
        tool_calls: [
          { tool: 'navigation', action: 'route', status: 'ready', summary: '规划到奶茶店的路线' },
          { tool: 'food', action: 'prepare_order', status: 'deferred', summary: '到店停车后再确认点单' }
        ]
      };
    }
    if (/咖啡/.test(text)) {
      return {
        assistant_message: '我已找到不影响接孩子时间的顺路咖啡方案，订单会在停车后确认。',
        goal: '下班接孩子并顺路取咖啡',
        constraints: ['18:20 前到校', '绕行不超过 5 分钟', '支付停车后确认'],
        intent: 'modify',
        plan: [
          { ...defaultPlan[0] },
          { ...defaultPlan[1], time: '18:14', subtitle: '保持 6 分钟到校缓冲' },
          { id: 'coffee', title: '顺路取咖啡', subtitle: '绕行约 3 分钟，支付停车后确认', time: '18:28', status: 'pending', tool: 'food', requires_confirmation: true },
          { ...defaultPlan[4], time: '18:52', subtitle: '咖啡取完后直接回家，预计电量 16%' }
        ],
        ui: { mode: 'parked', headline: '顺路咖啡已加入任务流', subheadline: '预计绕行 3 分钟，不影响到校时间', primary_action: '加入路线', secondary_action: '更换门店' },
        risk: { level: 'medium', reason: '支付需要停车后确认' },
        tool_calls: [
          { tool: 'food', action: 'search_coffee', status: 'ready', summary: '搜索顺路咖啡店' },
          { tool: 'payment', action: 'prepare_order', status: 'deferred', summary: '停车后确认支付' }
        ]
      };
    }
    if (/(机场|出差|航班|高铁)/.test(text)) {
      const destination = /高铁/.test(text) && !/机场|航班/.test(text) ? '高铁站' : '机场';
      return {
        assistant_message: '我已按到达时间倒推出发计划，并把导航、停车和行程提醒组织成一个任务流。',
        goal: `准时到达${destination}并完成出行准备`,
        constraints: ['预留拥堵缓冲', '驾驶中不展示长文本', '敏感日程仅本次使用'],
        intent: 'plan',
        plan: [
          { id: 'start', title: '确认出发时间', subtitle: '已读取行程时间与当前位置', time: '07:10', status: 'active', tool: 'calendar', requires_confirmation: false },
          { id: 'route', title: `导航前往${destination}`, subtitle: '已预留安检与拥堵缓冲', time: '07:20', status: 'pending', tool: 'navigation', requires_confirmation: false },
          { id: 'parking', title: '推荐停车或落客区', subtitle: '接近目的地时动态生成入口卡片', time: '08:00', status: 'pending', tool: 'navigation', requires_confirmation: false },
          { id: 'reminder', title: '提醒证件与行李', subtitle: '仅在停车或低负荷状态展示详情', time: '08:05', status: 'pending', tool: 'calendar', requires_confirmation: false }
        ],
        ui: { mode: 'parked', headline: `${destination}出行工作台`, subheadline: '导航、停车与提醒已合并', primary_action: '按计划出发', secondary_action: '调整出发时间' },
        risk: { level: 'low', reason: '当前处于停车状态，可完整查看计划' },
        tool_calls: [
          { tool: 'calendar', action: 'read_trip', status: 'ready', summary: '读取本次行程时间' },
          { tool: 'navigation', action: 'route', status: 'ready', summary: `规划到${destination}的路线` }
        ]
      };
    }
    const generalDestination = [
      ['医院', '医院', '18:08', '就诊提醒与临停信息已合并'],
      ['超市', '商超', '18:24', '购物停靠点已加入路线'],
      ['商场', '商场', '18:30', '停车入口和返回路线已准备']
    ].find(([keyword]) => text.includes(keyword));
    if (generalDestination) {
      const [, destination, eta, detail] = generalDestination;
      const plan = [
        { id: 'start', title: '从当前位置出发', subtitle: '已读取车辆位置与电量', time: '现在', status: 'active', tool: 'navigation', requires_confirmation: false },
        { id: 'route', title: `导航前往${destination}`, subtitle: detail, time: eta, status: 'pending', tool: 'navigation', requires_confirmation: false },
        { id: 'parking', title: '推荐停车点', subtitle: '接近目的地时只保留入口和步行方向', time: eta, status: 'pending', tool: 'navigation', requires_confirmation: false }
      ];
      if (/回家|到家/.test(text)) {
        plan.push({ id: 'home', title: '完成后回家', subtitle: '返程路线会根据停留时间重新计算', time: '待定', status: 'pending', tool: 'navigation', requires_confirmation: false });
      }
      return {
        assistant_message: `我已把前往${destination}的导航、停车和后续返程整理成可执行任务流。`,
        goal: `安全前往${destination}${plan.length > 3 ? '并安排回家路线' : ''}`,
        constraints: ['驾驶中不展示长文本', '停车信息接近目的地再提升', '路线变化需二次确认'],
        intent: 'plan',
        plan,
        ui: { mode: 'parked', headline: `${destination}出行工作台`, subheadline: '路线、停车和后续动作已随目标重组', primary_action: '按计划出发', secondary_action: '调整目的地' },
        risk: { level: 'low', reason: '当前可在出发前完整确认路线' },
        tool_calls: [
          { tool: 'navigation', action: 'route', status: 'ready', summary: `规划到${destination}的路线` },
          { tool: 'vehicle', action: 'read_battery', status: 'ready', summary: '确认电量满足本次行程' }
        ]
      };
    }
    return makeFromScene('plan', 'plan');
  }

  async function askAgent(message, { quiet = false } = {}) {
    const trimmed = String(message || '').trim();
    if (!trimmed) {
      renderScene('standby', true);
      els.goalInput.focus();
      return null;
    }
    if (handleFrontEndDemoTask(trimmed)) {
      return { ok: true, provider: 'local', model: 'Autolink UI Demo', data: { intent: 'vehicle_control' } };
    }
    setLoading(true);
    try {
      const response = await fetch('/api/agent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(state.apiKey ? { 'X-OpenRouter-Key': state.apiKey } : {})
        },
        body: JSON.stringify({
          message: trimmed,
          context: {
            scene: state.scene,
            driving: state.driving,
            privacy: state.privacy,
            battery: els.batteryValue.textContent,
            speed: Number(els.speedValue.textContent) || 0
          }
        })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || `HTTP ${response.status}`);
      renderProvider(result.provider, result.model, result.warning || '');
      renderAgentData({ ...(result.data || {}), user_message: trimmed });
      if (!quiet) toast(result.provider === 'openrouter' ? '免费模型已生成新的任务界面' : '离线 Agent 已生成新的任务界面');
      return result;
    } catch (error) {
      console.warn('远程 Agent 不可用，切换浏览器内置兜底 Agent：', error);
      const fallback = { ok: true, provider: 'local', model: 'Autolink Browser Agent', warning: null, data: { ...clientLocalAgent(trimmed), user_message: trimmed } };
      renderProvider(fallback.provider, fallback.model);
      renderAgentData(fallback.data);
      if (!quiet) toast('当前使用浏览器内置 Agent，完整交互仍可演示');
      return fallback;
    } finally {
      setLoading(false);
    }
  }

  function openConfirm({ icon = '✓', kicker = '需要确认', title, text, confirmText = '确认', onConfirm }) {
    els.modalIcon.textContent = icon;
    els.modalKicker.textContent = kicker;
    els.modalTitle.textContent = title;
    els.modalText.textContent = text;
    els.modalConfirm.textContent = confirmText;
    state.confirmHandler = typeof onConfirm === 'function' ? onConfirm : null;
    els.confirmModal.classList.add('open');
    els.confirmModal.setAttribute('aria-hidden', 'false');
  }

  function closeConfirm() {
    els.confirmModal.classList.remove('open');
    els.confirmModal.setAttribute('aria-hidden', 'true');
    state.confirmHandler = null;
  }

  function openDrawer(drawer) {
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
  }

  function closeDrawer(drawer) {
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
  }

  function openAgentStepConfirmation(item = {}, data = {}) {
    const description = [item.title, item.subtitle].filter(Boolean).join('，');
    const amount = description.match(/(\d+(?:\.\d+)?)\s*元/)?.[1];
    const copyByTool = {
      payment: {
        kicker: '支付确认',
        title: amount ? `确认支付 ${amount} 元？` : `确认“${item.title || '本次支付'}”？`,
        text: `${item.subtitle || '车辆已停稳，将使用已授权的支付方式。'} 本次支付不会被自动保存为长期偏好。`,
        confirmText: amount ? `支付 ${amount} 元` : '确认支付',
        success: amount ? `支付成功：${amount} 元` : '支付成功'
      },
      message: {
        kicker: '对外操作确认',
        title: `确认发送“${item.title || '这条消息'}”？`,
        text: `${item.subtitle || '消息内容已经生成。'} 发送前需要你的明确授权，Agent 不会读取无关聊天记录。`,
        confirmText: '确认发送',
        success: '消息已发送'
      },
      food: {
        kicker: '订单操作确认',
        title: `确认“${item.title || '本次订单'}”？`,
        text: `${item.subtitle || '订单信息已经准备完成。'} 涉及下单或支付的动作只会在确认后执行。`,
        confirmText: '确认订单',
        success: '订单操作已确认'
      },
      calendar: {
        kicker: '日程调整确认',
        title: `确认“${item.title || '调整日程'}”？`,
        text: item.subtitle || '确认后将更新本次行程时间和相关提醒。',
        confirmText: '确认调整',
        success: '时间安排已更新'
      },
      navigation: {
        kicker: '路线操作确认',
        title: `确认“${item.title || '更新路线'}”？`,
        text: item.subtitle || '确认后将更新当前导航路线。',
        confirmText: '确认路线',
        success: '导航路线已更新'
      },
      vehicle: {
        kicker: '车辆控制确认',
        title: `确认“${item.title || '车辆控制'}”？`,
        text: item.subtitle || '该车辆控制动作需要你的明确确认。',
        confirmText: '确认执行',
        success: '车辆控制已执行'
      }
    };
    const copy = copyByTool[item.tool] || {
      kicker: '操作确认',
      title: `确认执行“${item.title || data.goal || '当前任务'}”？`,
      text: item.subtitle || data.ui?.subheadline || '该步骤需要你的明确确认后才会执行。',
      confirmText: '确认执行',
      success: '操作已确认'
    };

    openConfirm({
      icon: getStepIcon(item, data.intent),
      ...copy,
      onConfirm: () => {
        toast(copy.success);
        advanceAgentPlan(1, { promptConfirmation: false });
      }
    });
  }

  function handlePrimary() {
    const scene = state.scene;
    if (scene === 'standby') {
      els.goalInput.focus();
      toast('请输入或说出一个出行目标');
      return;
    }
    if (scene === 'agent-plan' && state.demoMode === 'agent') {
      const plan = state.currentAgentData?.plan || [];
      const current = plan[state.activePlanIndex] || plan[0] || {};
      openAgentStepConfirmation(current, state.currentAgentData || {});
      return;
    }
    if (scene === 'plan') {
      openConfirm({
        icon: '↗',
        kicker: '开始任务流',
        title: '按当前计划出发？',
        text: '开始导航后，界面会自动进入低打扰驾驶模式。对外消息、支付和长期记忆仍会单独请求确认。',
        confirmText: '确认出发',
        onConfirm: () => renderScene('drive')
      });
      return;
    }
    if (scene === 'drive') {
      els.goalInput.focus();
      toast('Agent 已唤醒，可以直接说“通知家人”或“前方堵车”');
      startSpeechRecognition();
      return;
    }
    if (scene === 'incident') {
      toast('已保持原路线，系统会继续监控迟到风险');
      return;
    }
    if (scene === 'notify') {
      openConfirm({
        icon: '✉',
        kicker: '对外操作确认',
        title: '发送预计到达消息？',
        text: '将发送：“预计 18:12 到学校东门。”本次发送不会授权 Agent 查看其他聊天记录。',
        confirmText: '确认发送',
        onConfirm: () => {
          toast('预计到达消息已发送');
          renderScene(state.driving ? 'drive' : 'plan', true);
        }
      });
      return;
    }
    if (scene === 'cancel_meal') {
      openConfirm({
        icon: '✓',
        kicker: '任务变更',
        title: '确认取消取餐？',
        text: '接到小雨后将直接回家，预计 18:43 到家。此操作可在本次行程中撤销。',
        confirmText: '确认新计划',
        onConfirm: () => toast('晚餐任务已取消，路线已更新')
      });
      return;
    }
    if (scene === 'school') {
      openConfirm({
        icon: '✓',
        kicker: '乘员状态确认',
        title: '确认已接到小雨？',
        text: '确认后，取餐任务将自动提升到前台，学校卡片折叠为已完成。',
        confirmText: '已接到',
        onConfirm: () => renderScene('payment')
      });
      return;
    }
    if (scene === 'payment') {
      openConfirm({
        icon: '¥',
        kicker: '支付确认',
        title: '确认支付 68 元？',
        text: '车辆已停稳。支付使用已授权方式完成，本次操作不会被自动保存为长期偏好。',
        confirmText: '确认支付',
        onConfirm: () => {
          renderScene('finish');
          toast('支付成功，已完成取餐并导航回家');
        }
      });
      return;
    }
    if (scene === 'finish') {
      openConfirm({
        icon: '◌',
        kicker: '长期记忆授权',
        title: '设为工作日默认流程？',
        text: 'Agent 将记住“工作日优先接孩子后取餐”。该记忆可随时查看、修改或删除。',
        confirmText: '授权保存',
        onConfirm: () => toast('偏好已保存，可在记忆中心随时撤销')
      });
    }
  }

  function handleSecondary() {
    if (state.scene === 'standby') {
      els.goalInput.value = '我想去奶茶店喝杯奶茶';
      askAgent(els.goalInput.value);
      return;
    }
    if (state.scene === 'incident') {
      toast('已保持原路线，系统会继续监控迟到风险');
      return;
    }
    if (state.scene === 'payment') {
      openConfirm({
        icon: '×',
        kicker: '取消订单',
        title: '取消晚餐任务？',
        text: '取消后将直接导航回家，预计提前 12 分钟到达。',
        confirmText: '确认取消',
        onConfirm: () => renderScene('finish')
      });
      return;
    }
    if (state.scene === 'school') {
      askAgent('通知老师我已经到学校东门了');
      return;
    }
    if (state.scene === 'drive') {
      askAgent('今天不买饭了，接到孩子直接回家');
      return;
    }
    if (state.scene === 'finish') {
      toast('本次流程不会保存为长期偏好');
      return;
    }
    els.goalInput.focus();
    els.goalInput.select();
    toast('可以直接修改目标后重新生成任务流');
  }

  async function loadStatus() {
    try {
      const response = await fetch('/api/status', { cache: 'no-store' });
      const result = await response.json();
      if (!result.ok) return;
      if (state.apiKey) {
        renderProvider('openrouter', 'openrouter/free');
      } else {
        renderProvider(result.provider, result.model);
      }
    } catch (error) {
      renderProvider('local', 'Autolink Rule Agent');
      els.modelLabel.textContent = '请通过 server.py 启动完整版本';
    }
  }

  function startSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      toast('当前浏览器不支持语音识别，请使用 Chrome/Edge 或直接输入文字');
      els.goalInput.focus();
      return;
    }
    if (state.listening && state.recognition) {
      state.recognition.stop();
      return;
    }
    const recognition = new SpeechRecognition();
    state.recognition = recognition;
    recognition.lang = 'zh-CN';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onstart = () => {
      state.listening = true;
      els.micButton.classList.add('listening');
      els.voiceVisual.classList.add('active');
      toast('正在聆听…');
    };
    recognition.onresult = event => {
      let transcript = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        transcript += event.results[i][0].transcript;
      }
      els.goalInput.value = transcript.trim();
      if (event.results[event.results.length - 1].isFinal) askAgent(els.goalInput.value);
    };
    recognition.onerror = event => toast(`语音识别未完成：${event.error}`);
    recognition.onend = () => {
      state.listening = false;
      els.micButton.classList.remove('listening');
      els.voiceVisual.classList.remove('active');
    };
    recognition.start();
  }

  function bindEvents() {
    els.sendButton.addEventListener('click', () => askAgent(els.goalInput.value));
    els.goalInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        askAgent(els.goalInput.value);
      }
    });
    els.goalInput.addEventListener('input', () => {
      if (!els.goalInput.value.trim() && state.scene !== 'standby') renderScene('standby', true);
    });
    $$('.suggestions button').forEach(button => button.addEventListener('click', () => {
      els.goalInput.value = button.dataset.prompt || '';
      askAgent(els.goalInput.value);
    }));
    els.micButton.addEventListener('click', startSpeechRecognition);
    els.primaryAction.addEventListener('click', handlePrimary);
    els.secondaryAction.addEventListener('click', handleSecondary);
    els.demoSteps.addEventListener('click', event => {
      const button = event.target.closest('.demo-step');
      if (!button) return;
      if (button.dataset.scene === 'music') showBackgroundMusic();
      else if (button.dataset.scene === 'temperature') showTemperatureTask(22);
      else if (button.dataset.scene === 'departure') handleFrontEndDemoTask('调整出发时间');
      else if (button.dataset.scene === 'notify') askAgent('通知家人我预计18:12到学校');
      else if (button.dataset.scene === 'standby') {
        finishQuickTask();
        stopBackgroundMusic({ quiet: true });
        renderScene('standby');
      }
      else if (button.dataset.scene) {
        renderScene(button.dataset.scene);
        if (['incident', 'school', 'payment'].includes(button.dataset.scene)) {
          setTimeout(() => handlePrimary(), 120);
        }
      }
      else if (button.dataset.planIndex) renderPlanStep(button.dataset.planIndex);
    });
    els.resetButton.addEventListener('click', () => {
      els.goalInput.value = '';
      finishQuickTask();
      stopBackgroundMusic({ quiet: true });
      renderScene('standby');
    });

    els.prevMusicButton.addEventListener('click', () => {
      if (!state.backgroundMusic) return;
      prevMusic();
    });
    els.nextMusicButton.addEventListener('click', () => {
      if (!state.backgroundMusic) return;
      nextMusic();
    });
    els.stopMusicButton.addEventListener('click', () => openConfirm({
      icon: '■',
      kicker: '媒体控制',
      title: '停止播放音乐？',
      text: '音乐会停止，右下角的后台任务状态也会自动收起。',
      confirmText: '停止播放',
      onConfirm: () => stopBackgroundMusic()
    }));
    els.taskWorkbenchToggle.addEventListener('click', () => setTaskWorkbenchVisible(true));
    els.closeTaskWorkbench.addEventListener('click', () => setTaskWorkbenchVisible(false));

    els.privacyButton.addEventListener('click', () => {
      state.privacy = !state.privacy;
      els.body.classList.toggle('privacy', state.privacy);
      els.privacyButton.setAttribute('aria-pressed', String(state.privacy));
      toast(state.privacy ? '隐私模式已开启：当前语音和临时偏好不保存' : '隐私模式已关闭');
    });

    els.settingsButton.addEventListener('click', () => {
      els.apiKeyInput.value = state.apiKey;
      openDrawer(els.settingsDrawer);
    });
    $$('[data-drawer-close]').forEach(node => node.addEventListener('click', () => closeDrawer(els.settingsDrawer)));
    els.saveSettings.addEventListener('click', async () => {
      state.apiKey = els.apiKeyInput.value.trim();
      safeSessionSet('autolink_openrouter_key', state.apiKey);
      els.connectionResult.textContent = state.apiKey ? '正在调用免费模型测试连接…' : '已切换 Autolink 本地 Agent。';
      if (!state.apiKey) {
        renderProvider('local', 'Autolink Rule Agent');
        toast('已切换为 Autolink 本地 Agent');
        return;
      }
      const result = await askAgent('生成一个简短的连接测试任务：安全回家', { quiet: true });
      if (result?.provider === 'openrouter') {
        els.connectionResult.textContent = `连接成功：${result.model}`;
        toast('OpenRouter 免费模型连接成功');
      } else {
        els.connectionResult.textContent = result?.warning || '连接失败，已使用离线 Agent。请检查 API Key 或网络。';
      }
    });

    els.traceButton.addEventListener('click', () => openDrawer(els.traceDrawer));
    $$('[data-trace-close]').forEach(node => node.addEventListener('click', () => closeDrawer(els.traceDrawer)));

    els.modalConfirm.addEventListener('click', () => {
      const handler = state.confirmHandler;
      closeConfirm();
      if (handler) handler();
    });
    els.modalCancel.addEventListener('click', closeConfirm);
    $$('[data-modal-close]').forEach(node => node.addEventListener('click', closeConfirm));

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        closeConfirm();
        closeDrawer(els.settingsDrawer);
        closeDrawer(els.traceDrawer);
      }
    });
  }

  function init() {
    updateClock();
    setInterval(updateClock, 30_000);
    bindEvents();
    renderScene(els.goalInput.value.trim() ? 'plan' : 'standby', true);
    loadStatus();
  }

  init();
})();
