/* app.js — 界面与流程控制（分段写入，见文件末尾分段标记） */
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const el = (tag, cls, txt) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = txt;
    return n;
  };
  const stage = $('#stage');
  const els = {
    project: $('#tbProject'), sub: $('#tbSub'), steps: $('#steps'),
    dockInfo: $('#dockInfo'), bGen: $('#btnGen'), bRegen: $('#btnRegen'), bRevise: $('#btnRevise'),
    bApprove: $('#btnApprove'), bStop: $('#btnStop')
  };

  let cur = Store.current();
  if (cur && window.migrateProject) cur = window.migrateProject(cur);
  var app = { streamEl: null };
  let busy = null;          // 当前生成状态 {ctrl, step, text}
  let view = 'home';        // project | home | settings | trends
  const navFrom = { view: null };   // 记录子页面是从哪进来的
  let manualEdit = {};      // 人工手改缓存 {step: text}

  /* ---------- 工具 ---------- */
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._h);
    toast._h = setTimeout(() => { t.hidden = true; }, 2600);
  }
  function lockScroll(on) {
    document.body.style.overflow = on ? 'hidden' : '';
  }
  function sheet(html, onMount) {
    const s = $('#sheet');
    $('#sheetBody').innerHTML = html;
    s.hidden = false;
    s.classList.remove('hide');
    lockScroll(true);
    const close = $('.close', $('#sheetBody'));
    if (close) close.onclick = () => closeSheet();
    s.onclick = (e) => { if (e.target === s) closeSheet(); };
    if (onMount) onMount($('#sheetBody'));
  }
  function closeSheet() {
    if (window.__draftFlush) { try { window.__draftFlush(); } catch (e) {} window.__draftFlush = null; }
    $('#sheet').hidden = true; $('#sheet').classList.add('hide'); lockScroll(false);
  }
  function fmtTime(ts) {
    const d = new Date(ts);
    const z = (n) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
  }
  function persist() {
    if (!cur) return;
    if (!Store.save(cur)) toast('保存失败：存储空间可能已满，请先导出备份');
  }

  /* 保存当前屏幕上的手改内容 */
  function flushEdits() {
    if (!cur) return;
    const ta = $('textarea[data-manual]');
    const ed = $('#manualEdit');
    if (ed && ed.dataset.step === cur.step) {
      const s = cur.steps[ed.dataset.step];
      if (s.versions[s.sel]) s.versions[s.sel].text = ed.value;
      manualEdit[ed.dataset.step] = ed.value;
    }
    persist();
  }

  window.addEventListener('beforeunload', flushEdits);
  /* ===== 顶部与步骤条 ===== */
  function renderTop() {
    if (view === 'home') { els.project.textContent = '短篇工坊'; els.sub.textContent = '共 ' + Store.projects().length + ' 个项目'; return; }
    if (view === 'settings') { els.project.textContent = '设置'; els.sub.textContent = '接口与提示词'; return; }
    if (view === 'trends') { els.project.textContent = '热门方向库'; els.sub.textContent = cur ? ('已选 ' + ((cur.trends || []).length) + ' 个方向') : '先打开一个短篇再勾选'; return; }
    if (!cur) { els.project.textContent = '短篇工坊'; els.sub.textContent = '还没有项目'; return; }
    const t = Engine.tierInfo(cur);
    els.project.textContent = cur.title;
    els.sub.textContent = `${STEP_NAME[cur.step]} · 第${STEP_ORDER.indexOf(cur.step) + 1}/${STEP_ORDER.length} 步 · ${t.name} 约${t.words}字`;
  }

  function stepState(p, k) {
    const s = p.steps[k];
    if (s.status === 'done') return 'ok';
    if (s.status === 'ready') return 'ok';
    return '';
  }

  function renderSteps() {
    els.steps.innerHTML = '';
    if (view !== 'project' || !cur) { els.steps.hidden = true; return; }
    els.steps.hidden = false;
    STEP_ORDER.forEach((k, i) => {
      const c = el('button', 'step-chip ' + (cur.step === k ? 'cur ' : '') + stepState(cur, k));
      c.appendChild(el('span', 'dot'));
      c.appendChild(el('span', '', (i + 1) + ' ' + STEP_NAME[k]));
      c.onclick = () => {
        if (busy) { toast('正在生成，先等一下'); return; }
        const target = STEP_ORDER.indexOf(k);
        const curIdx = STEP_ORDER.indexOf(cur.step);
        if (target > curIdx + 0 && cur.steps[cur.step].status !== 'done' && target !== curIdx) {
          // 允许回看已完成的，往前跳需要当前步通过
          if (target !== curIdx && !STEP_ORDER.slice(0, target).every(x => cur.steps[x].status === 'done')) {
            if (!confirm('前面的环节还没通过，仍然要跳到「' + STEP_NAME[k] + '」吗？')) return;
          }
        }
        flushEdits();
        cur.step = k;
        persist();
        render();
      };
      els.steps.appendChild(c);
    });
  }

  function render() {
    flushEdits();
    if (cur && window.migrateProject) window.migrateProject(cur);
    renderTop();
    renderSteps();
    $('#btnExport').hidden = !(view === 'project' && cur);
    $('#btnSet').hidden = view === 'settings';
    $('#dock').classList.toggle('empty', view !== 'project' || !cur);
    document.body.classList.toggle('desk-mode', view === 'project' && !!cur && cur.step === 'manual');
    $('#steps').hidden = !(view === 'project' && cur);
    els.bStop.hidden = !busy;
    if (view === 'home') { renderHome(); return; }
    if (view === 'settings') { renderSettings(); return; }
    if (view === 'trends') { renderTrends(); return; }
    if (!cur) { renderEmpty(); return; }
    const k = cur.step;
    stage.innerHTML = '';
    const wrap = el('div');
    stage.appendChild(wrap);
    if (k !== 'manual') renderBrief(wrap);
    if (k === 'draft') renderDraft(wrap);
    else if (k === 'manual') renderManual(wrap);
    else renderStepDoc(wrap, k);
    updateDock();
  }

  /* 只刷新底栏文字，不重排整页（流式高频调用用这个） */
  let _wcT = 0;
  function tickDock() {
    const now = Date.now();
    if (now - _wcT < 80) return;   // 最多 12 次/秒，避免掉帧
    _wcT = now;
    if (!busy) return;
    const n = Engine.countWords(busy.text || '');
    els.dockInfo.textContent = busy.label + ' · 已生成 ' + n + ' 字';
  }

  function updateDock() {
    if (!cur) { ['bRevise','bRegen','bGen','bApprove'].forEach(k => els[k].hidden = true); return; }
    const k = cur.step;
    const s = cur.steps[k];
    const has = k === 'draft'
      ? !!(s.parts && s.parts[s.partIdx || 0])
      : k === 'manual' ? !!(s.editor && s.editor.trim())
      : !!(s.status && s.status !== 'idle' && Engine.cur(cur, k));
    const fb = (s.feedback || '').trim();
    const busyNow = !!busy;

    const isManual = k === 'manual';
    const isPolish = k === 'polish';
    els.bGen.hidden = busyNow || has || isManual;
    els.bRevise.hidden = busyNow || !has || isManual;
    els.bRegen.hidden = busyNow || !has || isManual;
    els.bApprove.hidden = busyNow || (!has && !isPolish);
    if (isPolish) {
      els.bGen.textContent = '✧ 润色这一稿';
      els.bGen.hidden = busyNow;
      els.bRegen.hidden = true;
      els.bRevise.hidden = true;
      els.bApprove.textContent = '不润色 · 直接进入人工修改';
      els.bApprove.hidden = busyNow;
    }
    if (isManual) {
      els.bApprove.textContent = '完成 · 这篇定稿了';
      els.dockInfo.textContent = '左边随便改（自动保存），右边是 AI 原文，不会被改动';
      return;
    }

    els.bRevise.textContent = k === 'draft' ? '✎ 按意见改本节' : '✎ 按意见改';
    els.bRevise.disabled = false;
    els.bRevise.classList.toggle('need-fb', !fb);
    els.bRevise.title = fb ? '带上原稿 + 你的意见，只改意见提到的地方' : '先在右边写审核意见';
    els.bRegen.textContent = k === 'draft' ? '↻ 重写本节' : '↻ 重新生成';
    els.bGen.textContent = k === 'draft' ? '写这一节' : '生成';
    els.bApprove.textContent = k === 'draft' ? '正文写完 · 直接进入润色' : '通过 · 进入下一环节';

    if (isPolish) {
      // 润色环节放在最后赋值，避免被上面的默认文案覆盖
      els.bGen.textContent = '✧ 润色这一稿';
      els.bGen.hidden = busyNow;
      els.bRegen.hidden = true;
      els.bRevise.hidden = true;
      els.bApprove.textContent = '不润色 · 直接进入人工修改';
      els.bApprove.hidden = busyNow;
    }

    if (busyNow) {
      const n = Engine.countWords(busy.text || '');
      els.dockInfo.textContent = busy.label + ' · 已生成 ' + n + ' 字';
    } else {
      const total = Engine.countWords(k === 'draft' ? Engine.joinDraft(cur) : Engine.cur(cur, k));
      const t = Engine.tierInfo(cur);
      els.dockInfo.textContent = has
        ? `目标 ${t.words} 字 · 当前 ${total} 字 · ${s.status === 'done' ? '已通过' : (fb ? '待按意见修改' : '待审核')}`
        : '填好左侧简报后点「生成」';
    }
  }

  /* ===== 简报 ===== */
  function renderBrief(root) {
    const c = el('div', 'card');
    const h = el('div', 'brief-head');
    const h3 = el('h3', '', '创作简报');
    const tw = el('input');
    tw.className = 'title-in';
    tw.placeholder = '标题';
    tw.value = cur.title;
    tw.oninput = () => { cur.title = tw.value || '未命名短篇'; persist(); renderTop(); };
    if (tw.value === '未命名短篇') tw.value = '';
    const hwrap = el('div', 'brief-title');
    hwrap.appendChild(h3); hwrap.appendChild(tw);
    h.appendChild(hwrap);
    tw.onblur = () => { if (!tw.value.trim()) tw.value = cur.title; };
    const btn = el('button', 'mini', '收起');
    h.appendChild(btn);
    c.appendChild(h);
    const body = el('div', 'brief-body');
    c.appendChild(body);
    btn.onclick = () => {
      const open = body.style.display !== 'none';
      body.style.display = open ? 'none' : '';
      btn.textContent = open ? '展开' : '收起';
    };
    const b = cur.brief;
    const mk = (key, label, ph, area) => {
      const f = el('div', 'field');
      f.appendChild(el('label', '', label));
      const i = area ? el('textarea') : el('input');
      if (area) i.rows = 2; else i.type = 'text';
      i.placeholder = ph || '';
      i.value = b[key] || '';
      i.oninput = () => { b[key] = i.value; persist(); };
      f.appendChild(i);
      return f;
    };
    const g = el('div', 'grid3');
    g.appendChild(mk('genre', '题材', '悬疑 / 都市异闻 / 女频爽文…'));
    g.appendChild(mk('tags', '标签', '反转、追妻火葬场、动物异闻…'));
    const pf = el('div', 'field');
    pf.appendChild(el('label', '', '人称视角'));
    const ps = el('select');
    ['第一人称', '第三人称', '双视角交替'].forEach(v => {
      const o = el('option', '', v); o.value = v; if (v === b.pov) o.selected = true; ps.appendChild(o);
    });
    ps.onchange = () => { b.pov = ps.value; persist(); };
    pf.appendChild(ps);
    g.appendChild(pf);
    body.appendChild(g);
    body.appendChild(mk('idea', '我的想法（越具体越好）', '例：一只流浪猫能替人实现一个愿望，代价是……', true));
    const g2 = el('div', 'grid2');
    g2.appendChild(mk('style', '文风要求', '碎嘴流、冷幽默、对话多…', true));
    g2.appendChild(mk('avoid', '不要写的', '不要金手指、不要大团圆、不写血腥…', true));
    body.appendChild(g2);

    const tf = el('div', 'field');
    tf.appendChild(el('label', '', '篇幅档位'));
    const tg = el('div', 'tier-row');
    Object.keys(TIERS).forEach(k => {
      const t = TIERS[k];
      const bb = el('button', 'tier-btn' + (cur.tier === k ? ' on' : ''));
      bb.innerHTML = '';
      bb.appendChild(el('b', '', t.name));
      bb.appendChild(el('span', '', t.min + '-' + t.max + ' 字 · ' + t.parts + ' 节'));
      bb.onclick = () => { flushEdits(); cur.tier = k; persist(); render(); };
      tg.appendChild(bb);
    });
    tf.appendChild(tg);
    body.appendChild(tf);
    root.appendChild(c);
  }

  /* ===== 选题：方案卡片（解析 AI 的三个方案，逐个选定） ===== */
  function parseOptions(text) {
    if (!text) return [];
    // 以【标题】作为方案分隔点
    const idx = [];
    let m;
    const re = /【标题】|标题[:：]\s*/g;
    while ((m = re.exec(text))) idx.push(m.index);
    if (idx.length < 1) return [];
    const out = [];
    idx.forEach((p, i) => {
      const seg = text.slice(p, i + 1 < idx.length ? idx[i + 1] : text.length).trim();
      out.push(seg);
    });
    return out.map(seg => {
      const title = (seg.match(/【标题】\s*(.+)/) || [])[1] || '';
      const tags = (seg.match(/【题材标签】\s*(.+)/) || [])[1] || '';
      const hook = (seg.match(/【一句话钩子】\s*(.+)/) || [])[1] || '';
      const setting = (seg.match(/【核心设定】\s*([\s\S]*?)(?=\n【|$)/) || [])[1] || '';
      return { text: seg, title: title.trim(), tags: tags.trim(), hook: hook.trim(), setting: setting.trim().replace(/\s+/g, ' ') };
    });
  }

  function renderTopicPicker(root, s, text) {
    const opts = parseOptions(text);
    const c = el('div', 'card');
    const h = el('h3', '', '选题方案');
    h.appendChild(el('span', 'tag', opts.length ? '共 ' + opts.length + ' 个 · 选一个再点「通过」' : ''));
    c.appendChild(h);
    if (!opts.length) {
      c.appendChild(el('div', 'hint', '这一版没有按【标题】分条，可直接在下面手动编辑，或用意见让 AI 重写。'));
      root.appendChild(c);
      return;
    }
    const curSel = s.picked;
    opts.forEach((o, i) => {
      const card = el('div', 'opt-card' + (curSel === i ? ' on' : ''));
      const top = el('div', 'opt-top');
      top.appendChild(el('span', 'opt-idx', String(i + 1)));
      top.appendChild(el('span', 'opt-title', o.title || '（无标题）'));
      const pick = el('button', 'mini opt-pick' + (curSel === i ? ' on' : ''), curSel === i ? '✓ 已选' : '选这个');
      pick.onclick = () => {
        flushEdits();
        s.picked = (s.picked === i ? null : i);
        // 选定方案即作为后续环节的选题
        s.versions[s.sel].picked = s.picked;
        persist(); render();
      };
      top.appendChild(pick);
      card.appendChild(top);
      if (o.tags) card.appendChild(el('div', 'opt-tags', o.tags));
      if (o.hook) card.appendChild(el('div', 'opt-hook', '钩子：' + o.hook));
      if (o.setting) card.appendChild(el('div', 'opt-set', o.setting.slice(0, 120)));
      const more = el('button', 'mini opt-more', '查看完整');
      more.onclick = () => sheet('<h2>方案 ' + (i + 1) + ' <button class="close">✕</button></h2><div class="doc">' + esc(o.text) + '</div>');
      card.appendChild(more);
      c.appendChild(card);
    });
    root.appendChild(c);
  }

  function esc(t) {
    return String(t).replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  }

  /* 取当前选定的方案作为下一环节的输入；没选就返回整版 */
  function topicForNext() {
    const s = cur.steps.topic;
    const text = Engine.cur(cur, 'topic');
    if (s.picked === null || s.picked === undefined) return text;
    const opts = parseOptions(text);
    return (opts[s.picked] && opts[s.picked].text) || text;
  }

  /* ===== 通用工序（选题/设定/大纲/润色） ===== */
  function renderStepDoc(root, k) {
    const s = cur.steps[k];
    const wrap = el('div', 'split');
    const left = el('div');
    const right = el('div');
    right.id = 'rightCol';
    wrap.appendChild(left); wrap.appendChild(right);
    root.appendChild(wrap);

    const doc = el('div', 'card');
    const head = el('h3', '', STEP_NAME[k]);
    head.appendChild(el('span', 'tag', versionTag(s)));
    doc.appendChild(head);

    if (s.versions.length > 1 || (s.status !== 'idle' && s.versions.length)) {
      const vt = el('div', 'vers');
      s.versions.forEach((v, i) => {
        const t = el('button', 'ver-tab' + (i === s.sel ? ' on' : ''), '稿 ' + (i + 1));
        t.onclick = () => { flushEdits(); s.sel = i; persist(); render(); };
        vt.appendChild(t);
      });
      doc.appendChild(vt);
    }

    if (k === 'topic') {
      const bar = el('div', 'topic-bar');
      const n = (cur.trends || []).length;
      const tb = el('button', 'mini' + (n ? ' on' : ''), n ? ('已选 ' + n + ' 个热门方向') : '参考热门方向');
      tb.onclick = openTrends;
      const cb = el('button', 'mini', '组合创意');
      cb.onclick = doCombo;
      const db = el('button', 'mini', '方向诊断');
      db.onclick = () => doFit('topic');
      bar.appendChild(tb); bar.appendChild(cb); bar.appendChild(db);
      left.appendChild(bar);
    }

    const box = el('div', 'card');
    box.id = 'docBox';
    const pre = el('div', 'doc');
    const text = Engine.cur(cur, k);
    pre.textContent = text || (busy ? '' : placeholderFor(k));
    if (busy && busy.step === k) pre.classList.add('streaming');
    if (!text && !busy) pre.style.color = '#b3aa9e';
    box.appendChild(pre);
    if (text && !(busy && busy.step === k)) {
      const ea = el('div', 'doc-ops');
      const b1 = el('button', 'mini', '手动编辑');
      b1.onclick = () => toggleManual(box, pre, k);
      const b2 = el('button', 'mini', '复制');
      b2.onclick = () => copy(text);
      ea.appendChild(b1); ea.appendChild(b2);
      if (k !== 'topic') {
        const b3 = el('button', 'mini fit-btn', '✧ AI 诊断');
        b3.onclick = () => doFit(k);
        ea.appendChild(b3);
      }
      box.appendChild(ea);
      box.appendChild(el('div', 'words', '共 ' + Engine.countWords(text) + ' 字'));
    }
    left.appendChild(box);

    fillRight(right, k, text);

    // 流式输出目标
    app.streamEl = pre;
  }

  /* 右侧栏内容：方案卡 / 字数分配 / 审核意见 / 历史 */
  function fillRight(root, k, text) {
    const s = cur.steps[k];
    const fit = fitOf(k);
    if (fit) {
      const meta = FIT_MAP[k] || { label: '诊断', prefix: '按诊断结果修改' };
      const fc = el('div', 'card fit-card');
      const fh = el('h3', '', meta.label);
      fh.appendChild(el('span', 'tag', fmtTime(fit.at)));
      fc.appendChild(fh);
      const fb = el('div', 'fit-body');
      parseFit(fit.text).forEach(b => {
        const sec = el('div', 'fit-sec');
        sec.appendChild(el('div', 'fit-h', b.title));
        b.lines.forEach(l => sec.appendChild(el('div', 'fit-li', l)));
        fb.appendChild(sec);
      });
      fc.appendChild(fb);
      const ops = el('div', 'doc-ops');
      const o1 = el('button', 'mini', '展开');
      o1.onclick = () => openFitSheet(k);
      const o2 = el('button', 'mini', '写进审核意见');
      o2.onclick = () => {
        s.feedback = (s.feedback ? s.feedback + '\n' : '') + meta.prefix + '：\n' + fit.text;
        persist(); render(); toast('已写进审核意见');
      };
      const o3 = el('button', 'mini', '重新诊断');
      o3.onclick = () => doFit(k);
      const o4 = el('button', 'mini danger', '清除');
      o4.onclick = () => { delete cur.fits[k]; persist(); render(); };
      ops.appendChild(o1); ops.appendChild(o2); ops.appendChild(o3); ops.appendChild(o4);
      fc.appendChild(ops);
      root.appendChild(fc);
    }
    if (k === 'topic' && text && !(busy && busy.step === k)) renderTopicPicker(root, s, text);
    root.appendChild(reviewCard(k));
    if (k === 'outline') root.appendChild(planCard());
    if (s.history && s.history.length) root.appendChild(historyCard(s));
    root.appendChild(el('div', 'pad'));
  }

  function versionTag(s) {
    if (busy && false) return '';
    if (s.status === 'done') return '已通过';
    if (s.status === 'ready') return '待审核 · 稿 ' + (s.sel + 1);
    return '未生成';
  }

  function placeholderFor(k) {
    return {
      topic: '点右下角「生成」，AI 会给出 3 个选题方案。也可以先在简报里写清你的想法，命中率更高。',
      setting: '基于已通过的选题，生成设定、人物、核心矛盾与情绪爆点。',
      outline: '生成分节大纲：每节都有目标、场景、beat、情绪走向和结尾钩子。',
      draft: '大纲通过后进入正文，可逐节写、也能一键全自动。',
      polish: '各节正文已直接拼接在这里（没有调用 AI）。\n直接点「不润色 · 直接进入人工修改」即可；想要 AI 打磨文字，再点「✧ 润色这一稿」。'
    }[k] || '';
  }

  function toggleManual(box, pre, k) {
    let ed = $('#manualEdit');
    if (ed) { closeManual(ed, pre, k); return; }

    const s = cur.steps[k];
    ed = el('textarea');
    ed.id = 'manualEdit';
    ed.dataset.step = k;
    ed.className = 'manual-editor';
    ed.value = Engine.cur(cur, k);
    pre.style.display = 'none';
    box.insertBefore(ed, pre);
    ed.focus();

    const btn = box.querySelector('.doc-ops .mini');
    if (btn) btn.textContent = '完成编辑';

    // 实时写回 + 同步右侧
    let timer = null;
    ed.oninput = () => {
      const v = ed.value;
      const ver = s.versions[s.sel];
      if (ver) ver.text = v;
      clearTimeout(timer);
      timer = setTimeout(() => {
        Store.save(cur);
        syncRight(k, v, ed);
      }, 250);
    };
    ed.onblur = () => {
      clearTimeout(timer);
      Store.save(cur);
      syncRight(k, v => v, ed);
    };
  }

  function closeManual(ed, pre, k) {
    const s = cur.steps[k];
    if (s.versions[s.sel]) s.versions[s.sel].text = ed.value;
    pre.textContent = ed.value || '（空）';
    pre.style.display = '';
    persist();
    ed.remove();
    const box = pre.closest('.card');
    const btn = box && box.querySelector('.doc-ops .mini');
    if (btn) btn.textContent = '手动编辑';
    syncRight(k, ed.value, null);
  }

  /* 只刷新右侧那一栏，避免整页重绘打断输入 */
  function syncRight(k, textOrFn, ed) {
    const holder = document.getElementById('rightCol');
    if (!holder) return;
    const box = document.getElementById('rightScroll');
    const top = box ? box.scrollTop : 0;
    const v = typeof textOrFn === 'function' ? textOrFn(Engine.cur(cur, k)) : textOrFn;
    const frag = document.createElement('div');
    fillRight(frag, k, v);
    holder.innerHTML = '';
    while (frag.firstChild) holder.appendChild(frag.firstChild);
    if (box) box.scrollTop = top;
    if (ed) {
      const e2 = document.getElementById('manualEdit');
      if (e2 && e2.value !== ed.value) {
        const pos = e2.selectionStart;
        e2.value = ed.value;
        try { e2.setSelectionRange(pos, pos); } catch (x) {}
      }
    }
  }


  function copy(t) {
    if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => toast('已复制'), () => fallbackCopy(t));
    else fallbackCopy(t);
  }
  function fallbackCopy(t) {
    const ta = el('textarea'); ta.value = t; document.body.appendChild(ta);
    ta.select(); try { document.execCommand('copy'); toast('已复制'); } catch (e) { toast('复制失败，请手动选中'); }
    ta.remove();
  }

  /* ===== 审核意见卡 ===== */
  function reviewCard(k) {
    const c = el('div', 'card review');
    c.appendChild(el('h4', '', '✍︎ 人工审核意见'));
    const ta = el('textarea');
    ta.placeholder = '写下要改的地方，越具体越好。例：第2节节奏太慢，删掉回忆段；女主不要哭，要冷着脸走掉。';
    ta.value = cur.steps[k].feedback || '';
    ta.oninput = () => { cur.steps[k].feedback = ta.value; persist(); };
    c.appendChild(ta);
    const row = el('div', 'review-row');
    const quick = [
      ['节奏太慢', '节奏太慢，砍掉铺垫和回忆，冲突提前'],
      ['人物不像', '人物说话太像同一个人，对话要拉开区分度'],
      ['AI味重', 'AI味太重，去掉升华句和形容词，多用具体动作'],
      ['不够爽', '情绪不够到位，该爆的地方要写透，别一笔带过'],
      ['开头不抓人', '开头300字不够抓人，用冲突或悬念重写开头']
    ];
    quick.forEach(([t, full]) => {
      const b = el('button', 'mini', t);
      b.onclick = () => { ta.value = (ta.value ? ta.value + '\n' : '') + full; cur.steps[k].feedback = ta.value; persist(); };
      row.appendChild(b);
    });
    c.appendChild(row);
    c.appendChild(el('div', 'hint', '写完意见，点右下角「按意见改一版」——AI 会带着现有稿件和你的意见重写。不写意见直接点，就是换个角度再抽一版。'));
    return c;
  }

  function planCard() {
    const c = el('div', 'card');
    c.appendChild(el('h3', '', '字数分配'));
    const plan = Engine.outlinePlan(Engine.cur(cur, 'outline'));
    const t = Engine.tierInfo(cur);
    if (!plan.length) { c.appendChild(el('div', 'hint', '还没有大纲')); return c; }
    const total = plan.reduce((a, b) => a + (b.words || 0), 0);
    plan.forEach((p, i) => {
      const r = el('div', 'plan-row');
      r.appendChild(el('span', 'pn', String(i + 1)));
      r.appendChild(el('span', 'ptt', p.title));
      r.appendChild(el('span', 'pw', (p.words || Math.round(t.words / plan.length)) + '字'));
      c.appendChild(r);
    });
    c.appendChild(el('div', 'hint', `合计约 ${total || t.words} 字 · 档位目标 ${t.min}-${t.max} 字`));
    return c;
  }

  function historyCard(s) {
    const c = el('div', 'card');
    c.appendChild(el('h3', '', '历史版本'));
    s.history.forEach((h, i) => {
      const r = el('div', 'hist-row');
      r.appendChild(el('span', '', fmtTime(h.at) + ' · ' + Engine.countWords(h.text) + '字'));
      const b = el('button', 'mini', '载入');
      b.onclick = () => {
        flushEdits();
        s.history.splice(i, 1);
        s.versions.push({ text: h.text, at: Date.now() });
        s.sel = s.versions.length - 1;
        s.status = 'ready';
        persist(); render();
      };
      r.appendChild(b);
      c.appendChild(r);
    });
    return c;
  }
  /* ===== 正文工序 ===== */
  function renderDraft(root) {
    const d = cur.steps.draft;
    d.parts = d.parts || [];
    const plan = Engine.outlinePlan(Engine.cur(cur, 'outline'));
    const total = plan.length || Engine.tierInfo(cur).parts;
    // 导语区（在正文之前，独立一块）
    renderLeadCard(root);

    const wrap = el('div', 'split');
    const left = el('div'); const right = el('div');
    wrap.appendChild(left); wrap.appendChild(right);
    root.appendChild(wrap);

    // 左：当前节内容（多稿）
    const card = el('div', 'card');
    const idx = Math.min(d.partIdx || 0, total - 1);
    const pt = d.parts[idx];
    const vers = (pt && pt.versions) || [];
    const sel = pt ? Math.min(pt.sel || 0, Math.max(0, vers.length - 1)) : 0;
    const body = vers[sel] ? vers[sel].body : '';

    const head = el('h3', '', '正文 · 第' + (idx + 1) + ' / ' + total + ' 节');
    head.appendChild(el('span', 'tag', body ? Engine.countWords(body) + ' 字' : '未写'));
    card.appendChild(head);

    if (vers.length) {
      const vt = el('div', 'vers');
      vers.forEach((v, i2) => {
        const t = el('button', 'ver-tab' + (i2 === sel ? ' on' : ''), '稿 ' + (i2 + 1));
        t.onclick = () => {
          flushEdits();
          pt.sel = i2;
          Store.save(cur); render();
        };
        const del = el('span', 'ver-x', '×');
        del.title = '删除这一稿';
        del.onclick = (ev) => {
          ev.stopPropagation();
          if (vers.length <= 1) { toast('至少要留一稿'); return; }
          if (!confirm('删除「稿 ' + (i2 + 1) + '」？删了就找不回来了。')) return;
          pt.versions.splice(i2, 1);
          if (pt.sel >= pt.versions.length) pt.sel = pt.versions.length - 1;
          Store.save(cur); render();
          toast('已删除稿 ' + (i2 + 1));
        };
        t.appendChild(del);
        vt.appendChild(t);
      });
      card.appendChild(vt);
    }

    const pre = el('div', 'doc');
    if (body) {
      pre.textContent = body;
      if (busy && busy.step === 'draft' && busy.partIdx === idx) pre.classList.add('streaming');
    } else {
      pre.textContent = busy && busy.step === 'draft' ? '' : '这一节还没写。点「写这一节」，或点「全自动」。';
      pre.style.color = '#6e6b78';
      if (busy && busy.step === 'draft') pre.classList.add('streaming');
    }
    card.appendChild(pre);

    const issuesNow = vers[sel] ? (vers[sel].issues || []) : [];
    if (issuesNow.length) {
      const box = el('div', 'issue-box');
      issuesNow.forEach(it => {
        const line = el('div', 'issue-line ' + (it.level === 'error' ? 'err' : ''));
        line.textContent = (it.level === 'error' ? '● ' : '○ ') + it.msg;
        box.appendChild(line);
      });
      const recheck = el('button', 'mini', '重新检查');
      recheck.onclick = () => {
        const info = CHECK.parseSetting(Engine.cur(cur, 'setting'));
        vers[sel].issues = CHECK.checkText(info, body, { banned: CHECK.parseBanned(Engine.cur(cur, 'setting')) });
        Store.save(cur); render();
      };
      box.appendChild(recheck);
      card.appendChild(box);
    }

    // 操作区
    const ops = el('div', 'doc-ops');
    const bPrev = el('button', 'mini', '← 上一节');
    bPrev.onclick = () => { if (idx > 0) { flushEdits(); d.partIdx = idx - 1; Store.save(cur); render(); } };
    const bNext = el('button', 'mini', '下一节 →');
    bNext.onclick = () => { if (idx < total - 1) { flushEdits(); d.partIdx = idx + 1; Store.save(cur); render(); } };
    const bEdit = el('button', 'mini', '手动编辑');
    bEdit.onclick = () => openPartEditor(card, pre, pt, sel, idx);
    const bCopy = el('button', 'mini', '复制');
    bCopy.onclick = () => copy(body);
    const bDiag = el('button', 'mini fit-btn', '✧ AI 诊断本节');
    bDiag.onclick = () => doFit('draft');
    const bDel = el('button', 'mini danger', '删除这一稿');
    bDel.onclick = () => {
      if (!vers.length) { toast('这一节还没有稿'); return; }
      if (vers.length <= 1) { toast('至少要留一稿'); return; }
      if (!confirm('删除「稿 ' + (sel + 1) + '」？删了就找不回来了。')) return;
      pt.versions.splice(sel, 1);
      if (pt.sel >= pt.versions.length) pt.sel = pt.versions.length - 1;
      Store.save(cur); render();
    };
    ops.appendChild(bPrev); ops.appendChild(bNext); ops.appendChild(bEdit);
    ops.appendChild(bCopy); ops.appendChild(bDiag);
    if (vers.length > 1) ops.appendChild(bDel);
    card.appendChild(ops);

    left.appendChild(card);
    app.streamEl = card.querySelector('.doc');

    // 右：节列表 + 总控 + 审核
    const listC = el('div', 'card');
    listC.appendChild(el('h3', '', '分节进度'));
    const pr = el('div', 'parts');
    for (let i = 0; i < total; i++) {
      const pt = d.parts[i];
      const row = el('div', 'part-row' + (i === idx ? ' on' : '') + (pt ? ' done' : ''));
      row.appendChild(el('span', 'pi', pt ? '✓' : String(i + 1)));
      const title = (plan[i] && plan[i].title) || (pt && pt.title) || '第' + (i + 1) + '节';
      row.appendChild(el('span', 'pt', title.replace(/\s*\d+节\s*\|?/, ' ').trim() || title));
      const iss = (pt && pt.issues) || [];
      if (iss.length) {
        const bad = iss.filter(x => x.level === 'error').length;
        row.appendChild(el('span', 'issue-badge' + (bad ? ' err' : ''), '⚠ ' + iss.length));
      }
      row.appendChild(el('span', 'pw', pt ? Engine.countWords(Engine.partBody(cur, i)) + '字' + (pt.versions && pt.versions.length > 1 ? ' · ' + pt.versions.length + '稿' : '') : ((plan[i] && plan[i].words) ? plan[i].words + '字' : '')));
      row.onclick = () => { flushEdits(); d.partIdx = i; persist(); render(); };
      pr.appendChild(row);
    }
    listC.appendChild(pr);
    const totalWords = d.parts.reduce(function (a, p, i) { return a + Engine.countWords(Engine.partBody(cur, i)); }, 0);
    const t = Engine.tierInfo(cur);
    listC.appendChild(el('div', 'words', `已写 ${d.parts.filter(Boolean).length}/${total} 节，合计 ${totalWords} 字（目标 ${t.words} 字）`));
    const auto = el('button', 'primary-btn wide', busy ? '生成中…' : (d.parts.filter(Boolean).length ? '全自动续写剩余节' : '全自动写完所有节'));
    auto.style.marginTop = '10px';
    auto.onclick = () => doAutoDraft();
    auto.disabled = !!busy;
    listC.appendChild(auto);
    right.appendChild(listC);
    renderCheckCard(right);
    right.appendChild(reviewCard('draft'));
  }

  /* ===== 生成动作 ===== */
  function setBusy(label, step) {
    busy = { ctrl: new AbortController(), label, step, text: '' };
    render();
  }
  function endBusy(err) {
    busy = null;
    if (err) { toast(err.message || String(err)); }
    persist();
    render();
  }

  async function doGen(k, opts) {
    // opts.mode: 'fresh' 重新生成 | 'revise' 带原稿改

    if (busy) return;
    if (!Store.cfg().apiKey) { openSettings(); toast('先填 API Key'); return; }
    flushEdits();
    opts = opts || {};
    const s = cur.steps[k];
    const mode = (opts && opts.mode) || 'fresh';
    // 润色：走分段处理，避免一次输出被截断
    if (k === 'polish') return doPolishChunks(opts);
    const cards = mode === 'revise' ? 1 : Math.max(1, Math.min(4, Store.cfg().cards || 1));
    if (mode === 'revise' && !(s.feedback || '').trim()) { toast('先写审核意见'); return; }
    // 有旧稿就存进历史，方便退回
    const old = Engine.cur(cur, k);
    if (old && opts.keepHistory !== false) {
      s.history = s.history || [];
      s.history.unshift({ text: old, at: Date.now() });
      if (s.history.length > 8) s.history.length = 8;
    }
    setBusy('正在生成' + STEP_NAME[k], k);
    const fbSave = s.feedback;
    try {
      for (let i = 0; i < cards; i++) {
        if (busy.ctrl.signal.aborted) throw new Error('已停止');
        busy.label = mode === 'revise' ? '正在按意见修改' + STEP_NAME[k] : '正在重新生成' + STEP_NAME[k];
        busy.text = '';
        app.streamEl && app.streamEl.textContent === '' ;
        const runner = mode === 'revise' ? Engine.reviseStep : Engine.genStep;
        const out = await runner(cur, k, (d, full) => {
          busy.text = full;
          if (app.streamEl) app.streamEl.textContent = full;
          tickDock();
        }, busy.ctrl.signal);
        s.versions.push({ text: out.trim(), at: Date.now() });
        s.sel = s.versions.length - 1;
        if (k === 'topic') s.picked = null;
        s.status = 'ready';
        Store.save(cur);          // 立刻持久化
        persist();
      }
      s.history = s.history || [];
      endBusy();
    } catch (e) {
      s.feedback = fbSave;
      endBusy(e);
    }
  }

  async function doRegen() {
    if (!cur) return;
    flushEdits();
    const k = cur.step;
    if (k === 'draft') return doDraftPart(cur.steps.draft.partIdx || 0, { mode: 'fresh' });
    const s = cur.steps[k];
    const fb = (s.feedback || '').trim();
    const msg = fb
      ? '重新生成会**不带上一版原稿**，让 AI 从头写一版（你的意见仍会作为要求带上）。\n\n要这样吗？\n确定 = 重新生成\n取消 = 用「✎ 按意见改」在上一版上改'
      : '没有写审核意见，会从头重新生成一版。继续？';
    if (!confirm(msg)) return;
    await doGen(k, { mode: 'fresh' });
  }

  async function doRevise() {
    if (!cur) return;
    if (busy) { toast('正在生成，稍等'); return; }
    flushEdits();
    const k = cur.step;
    const fb = (cur.steps[k].feedback || '').trim();
    if (!fb) {
      toast('先在右下角「人工审核意见」里写下要改什么');
      const ta = $('.review textarea');
      if (ta) { ta.focus(); ta.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      return;
    }
    if (k === 'draft') return doDraftPart(cur.steps.draft.partIdx || 0, { mode: 'revise' });
    await doGen(k, { mode: 'revise' });
  }



  async function doDraftPart(idx, opts) {
    if (busy) return;
    if (!Store.cfg().apiKey) { openSettings(); return; }
    flushEdits();
    const d = cur.steps.draft;
    const mode = (opts && opts.mode) || 'fresh';
    if (mode === 'revise' && !(d.feedback || '').trim()) { toast('先写审核意见'); return; }
    const pt = d.parts[idx];
    const hasVers = !!(pt && pt.versions && pt.versions.length);
    if (mode === 'revise' && !hasVers) { toast('这一节还没写，先用「写这一节」'); return; }

    setBusy(mode === 'revise' ? '正在按意见改第' + (idx + 1) + '节' : '正在写第' + (idx + 1) + '节', 'draft');
    busy.partIdx = idx;
    try {
      let bodyText = '';
      if (mode === 'revise') {
        const curV = pt.versions[pt.sel || 0];
        const P = PROMPTS.get();
        const rule = PROMPTS.fill(Engine.REVISE_RULE, {
          prevText: (pt.title || '') + '\n' + curV.body,
          feedback: d.feedback
        });
        const ctx = Engine.buildContext(cur, 'draft', Engine.tierInfo(cur));
        bodyText = await API.chat({
          messages: API.buildMessages(P.system + '\n\n' + rule, ctx),
          onDelta: (dd, full) => { busy.text = full; if (app.streamEl) app.streamEl.textContent = full; tickDock(); },
          signal: busy.ctrl.signal
        });
        bodyText = bodyText.trim();
        // 按意见改：直接覆盖当前稿，不新增
        curV.body = bodyText;
        curV.at = Date.now();
        try {
          const info = CHECK.parseSetting(Engine.cur(cur, 'setting'));
          curV.issues = CHECK.checkText(info, bodyText, { banned: CHECK.parseBanned(Engine.cur(cur, 'setting')) });
        } catch (e) { curV.issues = []; }
      } else {
        bodyText = await Engine.genPart(cur, idx, (dd, full) => {
          busy.text = full;
          if (app.streamEl) app.streamEl.textContent = full;
          tickDock();
        }, busy.ctrl.signal);
        bodyText = bodyText.trim();
        const plan = Engine.outlinePlan(Engine.cur(cur, 'outline'));
        const nv = { body: bodyText, at: Date.now(), issues: [] };
        try {
          const info = CHECK.parseSetting(Engine.cur(cur, 'setting'));
          nv.issues = CHECK.checkText(info, bodyText, { banned: CHECK.parseBanned(Engine.cur(cur, 'setting')) });
        } catch (e) { nv.issues = []; }
        if (!d.parts[idx]) d.parts[idx] = { title: (plan[idx] && plan[idx].title) || ('第' + (idx + 1) + '节'), versions: [], sel: 0 };
        if (!Array.isArray(d.parts[idx].versions)) d.parts[idx].versions = [];
        d.parts[idx].versions.push(nv);          // 重新生成 = 新增一稿
        d.parts[idx].sel = d.parts[idx].versions.length - 1;
      }
      d.partIdx = idx;
      d.status = 'ready';
      Store.save(cur);
      endBusy();
    } catch (e) { endBusy(e); }
  }


  async function doAutoDraft() {
    if (busy) return;
    if (!Store.cfg().apiKey) { openSettings(); return; }
    flushEdits();
    const d = cur.steps.draft;
    d.parts = d.parts || [];
    const plan = Engine.outlinePlan(Engine.cur(cur, 'outline'));
    const total = plan.length || Engine.tierInfo(cur).parts;
    let start = 0;
    while (start < total && d.parts[start]) start++;
    if (start >= total) start = 0;
    const meta = { label: '正在写第' + (start + 1) + '节', step: 'draft', text: '', ctrl: new AbortController(), partIdx: start };
    busy = meta;
    render();
    try {
      await Engine.autoDraft(cur, start, {
        cancelled: () => busy && busy.ctrl.signal.aborted,
        signal: meta.ctrl.signal,
        onDelta: (i, dd, full) => {
          busy.label = '正在写第' + (i + 1) + ' / ' + total + ' 节';
          busy.text = full;
          busy.partIdx = i;
          if (app.streamEl) app.streamEl.textContent = full;
          tickDock();
        },
        onPartDone: (i, p) => { busy.partIdx = i + 1; d.partIdx = Math.min(i + 1, total - 1); }
      });
      d.status = 'ready';
      endBusy();
    } catch (e) { endBusy(e); }
  }

  /* 分段润色：长文一次输出会被 max_tokens 截断，改成分段处理再拼接 */
  async function doPolishChunks(opts) {
    if (busy) return;
    flushEdits();
    const s = cur.steps.polish;
    const mode = (opts && opts.mode) || 'fresh';
    const prev = Engine.cur(cur, 'polish');
    if (mode === 'revise' && !(s.feedback || '').trim()) { toast('先写审核意见'); return; }
    // 改写：以当前润色稿为源；重新生成：以草稿为源
    // 正文存的是分节数据，需要先拼成全文
    const draftText = Engine.joinDraft(cur) || Engine.cur(cur, 'draft');
    const source = mode === 'revise' && prev ? prev : draftText;
    if (!source) { toast('还没有正文，先去完成分节正文'); return; }
    if (prev) { s.history = s.history || []; s.history.unshift({ text: prev, at: Date.now() }); if (s.history.length > 8) s.history.length = 8; }

    window.__polishSource = () => source;
    setBusy('正在分段润色', 'polish');
    try {
      const out = await Engine.polishInChunks(cur, {
        cancelled: () => busy && busy.ctrl.signal.aborted,
        signal: busy.ctrl.signal,
        onProgress: (i, total, acc) => {
          busy.label = '正在润色第 ' + (i + 1) + ' / ' + total + ' 段';
          busy.text = (busy._done || '') + (acc || '');
          updateDock();
        }
      });
      s.versions.push({ text: out.trim(), at: Date.now() });
      s.sel = s.versions.length - 1;
      s.status = 'ready';
      window.__polishSource = null;
      endBusy();
      const n = Engine.countWords(out);
      toast('润色完成，共 ' + n + ' 字');
    } catch (e) { window.__polishSource = null; endBusy(e); }
  }

  /* 基于勾选的热门方向生成组合创意 */
  async function doCombo() {
    if (busy || !cur) return;
    if (!Store.cfg().apiKey) { openSettings(); toast('先填 API Key'); return; }
    const ids = cur.trends || [];
    if (!ids.length) { toast('先去「参考热门方向」勾几个方向'); openTrends(); return; }
    flushEdits();
    const cards = TRENDS.all().filter(c => ids.includes(c.id));
    const P = PROMPTS.get();
    const s = cur.steps.topic;
    setBusy('正在组合创意', 'topic');
    try {
      const out = await API.chat({
        messages: API.buildMessages(P.system, PROMPTS.fill(P.trendSuggest, {
          trends: TRENDS.brief(cards),
          brief: Engine.briefText(cur.brief) || '（未填，自由发挥，但要有番茄短篇的爽感）',
          feedback: (s.feedback || '').trim() ? '作者的意见：\n' + s.feedback : ''
        })),
        onDelta: (d, full) => {
          busy.text = full;
          if (app.streamEl) app.streamEl.textContent = full;
          updateDock();
        },
        signal: busy.ctrl.signal
      });
      s.versions.push({ text: out.trim(), at: Date.now() });
      s.sel = s.versions.length - 1;
      s.status = 'ready';
      s.picked = null;
      endBusy();
    } catch (e) { endBusy(e); }
  }

  /* 方向命中判断：评估现有想法 */
  /* 各环节的诊断提示词与上下文 */
  const FIT_MAP = {
    topic: { key: 'trendFit', label: '方向诊断', prefix: '按诊断结果调整方向' },
    setting: { key: 'fitSetting', label: '设定诊断', prefix: '按诊断结果修改设定' },
    outline: { key: 'fitOutline', label: '大纲诊断', prefix: '按诊断结果修改大纲' },
    draft: { key: 'fitDraft', label: '本节诊断', prefix: '按诊断结果修改本节' },
    polish: { key: 'fitPolish', label: '定稿体检', prefix: '按诊断结果修改定稿' }
  };

  function fitOf(k) { return (cur && cur.fits && cur.fits[k]) || null; }

  function buildFitVars(k) {
    const t = Engine.tierInfo(cur);
    const base = { brief: Engine.briefText(cur.brief) || '（简报为空）', tier: t.name, words: t.words, parts: t.parts, feedback: '' };
    if (k === 'topic') {
      const cards = TRENDS.all();
      const ids = cur.trends || [];
      const picked = ids.length ? cards.filter(c => ids.includes(c.id)) : cards;
      return Object.assign(base, {
        topic: Engine.cur(cur, 'topic').slice(0, 3000) || '（还没有选题稿）',
        trends: TRENDS.brief(picked),
        feedback: (cur.steps.topic.feedback || '').trim() ? '作者补充：' + cur.steps.topic.feedback : ''
      });
    }
    return Object.assign(base, {
      doc: Engine.cur(cur, k).slice(0, 8000),
      topic: window.pickedTopic ? window.pickedTopic() : Engine.cur(cur, 'topic'),
      setting: Engine.cur(cur, 'setting'),
      outline: Engine.cur(cur, 'outline'),
      feedback: (cur.steps[k].feedback || '').trim() ? '作者补充：' + cur.steps[k].feedback : ''
    });
  }

  async function doFit(stepKey) {
    if (busy || !cur) return;
    if (!Store.cfg().apiKey) { openSettings(); toast('先填 API Key'); return; }
    const k = stepKey || cur.step;
    const meta = FIT_MAP[k];
    if (!meta) return;
    flushEdits();
    if (k !== 'topic' && !Engine.cur(cur, k) && !(k === 'draft' && (cur.steps.draft.parts || []).length)) {
      toast('还没有稿子，先生成一版'); return;
    }
    const P = PROMPTS.get();
    // 正文按当前节诊断
    let vars = buildFitVars(k);
    if (k === 'draft') {
      const d = cur.steps.draft;
      const idx = d.partIdx || 0;
      const part = (d.parts || [])[idx];
      vars.doc = part ? (part.title + '\n' + Engine.partBody(cur, (cur.steps.draft.partIdx || 0))).slice(0, 8000) : '';
      meta.label = '第' + (idx + 1) + '节诊断';
    }
    setBusy('正在' + meta.label.replace('诊断', '诊断') + '…', k === 'draft' ? 'draft' : k);
    try {
      const out = await API.chat({
        messages: API.buildMessages(P.system, PROMPTS.fill(P[meta.key], vars)),
        onDelta: (d, full) => { busy.text = full; tickDock(); },
        signal: busy.ctrl.signal
      });
      cur.fits = cur.fits || {};
      cur.fits[k] = { text: out.trim(), at: Date.now() };
      endBusy();
      openFitSheet(k);
    } catch (e) { endBusy(e); }
  }



  function openFitSheet(stepKey) {
    const k = stepKey || cur.step;
    const fit = fitOf(k);
    if (!fit) { toast('还没有诊断结果'); return; }
    const meta = FIT_MAP[k] || { label: '诊断', prefix: '按诊断结果修改' };
    const blocks = parseFit(fit.text);
    let html = '<h2>' + meta.label + ' <button class="close">✕</button></h2>';
    html += '<div class="fit-body">';
    blocks.forEach(b => {
      html += '<div class="fit-sec"><div class="fit-h">' + esc(b.title) + '</div>';
      b.lines.forEach(l => { html += '<div class="fit-li">' + esc(l) + '</div>'; });
      html += '</div>';
    });
    html += '</div>';
    html += '<div class="sheet-acts">' +
      '<button class="ghost-btn" id="fitCopy">复制全文</button>' +
      '<button class="ghost-btn" id="fitToFb">写进审核意见</button>' +
      '<button class="primary-btn" id="fitAgain">重新诊断</button></div>';
    sheet(html, (body) => {
      $('#fitCopy', body).onclick = () => { copy(fit.text); toast('已复制'); };
      $('#fitToFb', body).onclick = () => {
        const s2 = cur.steps[k];
        s2.feedback = (s2.feedback ? s2.feedback + '\n' : '') + meta.prefix + '：\n' + fit.text;
        persist(); closeSheet(); render(); toast('已写进审核意见');
      };
      $('#fitAgain', body).onclick = () => { closeSheet(); doFit(k); };
    });
  }


  function parseFit(t) {
    const out = [];
    let curSec = null;
    String(t).split('\n').forEach(raw => {
      const line = raw.trim();
      if (!line) return;
      const m = line.match(/^【(.+?)】\s*(.*)$/);
      if (m) {
        curSec = { title: m[1], lines: [] };
        if (m[2]) curSec.lines.push(m[2]);
        out.push(curSec);
      } else if (curSec) {
        curSec.lines.push(line.replace(/^[-•·]\s*/, ''));
      }
    });
    if (!out.length) out.push({ title: '诊断', lines: String(t).split('\n').map(x => x.trim()).filter(Boolean) });
    return out;
  }

  function doApprove() {
    if (busy || !cur) return;
    flushEdits();
    const k = cur.step;
    const s = cur.steps[k];
    if (!Engine.cur(cur, k) && !(k === 'draft' && (s.parts || []).length)) {
      if (k === 'polish') {
        const joined = Engine.joinDraft(cur);
        if (!joined.trim()) { toast('还没有正文内容'); return; }
        if (!s.versions || !s.versions.length) { s.versions = [{ text: joined, at: Date.now(), plain: true }]; s.sel = 0; }
        s.status = s.status || 'joined';
      } else { toast('还没有内容'); return; }
    }
    if (k === 'draft') {
      const plan = Engine.outlinePlan(Engine.cur(cur, 'outline'));
      const total = plan.length || Engine.tierInfo(cur).parts;
      if ((s.parts || []).length < total) { if (!confirm('还有节没写完，仍然通过？')) return; }
      s.versions = [{ text: Engine.joinDraft(cur), at: Date.now() }];
      s.sel = 0;
      // 直接机械拼接进「润色成稿」，不调用 AI
      const joined = Engine.joinDraft(cur);
      const ps = cur.steps.polish;
      ps.versions = [{ text: joined, at: Date.now(), plain: true }];
      ps.sel = 0;
      ps.status = 'joined';
    }
    s.status = 'done';
    if (k === 'topic') {
      const opts = parseOptions(Engine.cur(cur, 'topic'));
      if (opts.length && (s.picked === null || s.picked === undefined)) {
        if (!confirm('还没选方案。直接通过的话，会把全部 ' + opts.length + ' 个方案一起交给下一步。\n\n要先去选一个吗？\n  确定 = 不选了，一起交给下一步\n  取消 = 回去选')) return;
      }
      if (opts.length && s.picked !== null && s.picked !== undefined && opts[s.picked] && opts[s.picked].title) {
        if (cur.title === '未命名短篇' || !cur.title.trim()) cur.title = opts[s.picked].title;
      }
    }
    const i = STEP_ORDER.indexOf(k);
    if (i < STEP_ORDER.length - 1) cur.step = STEP_ORDER[i + 1];
    persist();
    toast('已通过，进入「' + STEP_NAME[cur.step] + '」');
    render();
  }
  /* ===== 热门方向库 ===== */
  function openTrends() {
    flushEdits();
    if (view !== 'trends') navFrom.view = view;
    view = 'trends';
    render();
  }
  function backFromTrends() { view = cur ? 'project' : 'home'; render(); }

  function renderTrends() {
    stage.innerHTML = '';
    const cards = TRENDS.all();
    const picked = (cur && cur.trends) || [];

    // 顶部操作
    const c = el('div', 'card');
    const h = el('h3', '', '热门方向库');
    h.appendChild(el('span', 'tag', cards.length + ' 个方向'));
    c.appendChild(h);
    c.appendChild(el('div', 'hint', '来源：番茄作家课堂官方文章。勾选后，选题/设定/大纲生成时会自动参考这些方向。'));

    if (cur) {
      const sw = el('label', 'switch-row');
      const cb = el('input'); cb.type = 'checkbox';
      cb.checked = cur.useTrends !== false;
      const cnt = (cur.trends || []).length;
      const stat = el('span', '', cnt
        ? (cur.useTrends !== false ? '✓ 已选 ' + cnt + ' 个方向，会在选题/设定/大纲里自动参考' : '已选 ' + cnt + ' 个方向，但已关闭参考（生成时不会带上）')
        : '还没选方向');
      stat.className = 'switch-note' + (cnt && cur.useTrends !== false ? ' on' : '');
      cb.onchange = () => { cur.useTrends = cb.checked; persist(); render(); };
      sw.appendChild(cb);
      sw.appendChild(el('span', '', '生成时自动参考这些方向'));
      c.appendChild(sw);
      c.appendChild(stat);
    }
    if (cur && navFrom.view === 'project') {
      const backBtn = el('button', 'primary-btn back-btn', '← 返回「' + (cur.title || '短篇') + '」');
      backBtn.onclick = () => { navFrom.view = null; flushEdits(); view = 'project'; render(); };
      c.appendChild(backBtn);
    }
    const acts = el('div', 'doc-ops');
    const b1 = el('button', 'mini', '＋ 粘贴新课堂文章');
    b1.onclick = openTrendImport;
    const b2 = el('button', 'mini', '检查更新');
    b2.onclick = checkTrendUpdates;
    acts.appendChild(b1); acts.appendChild(b2);
    c.appendChild(acts);
    stage.appendChild(c);

    if (!cards.length) {
      const e = el('div', 'card');
      e.appendChild(el('div', 'hint', '方向库是空的，点上面「粘贴新课堂文章」导入。'));
      stage.appendChild(e);
      return;
    }

    // 卡片列表
    cards.forEach(card => {
      const box = el('div', 'card trend-card' + (picked.includes(card.id) ? ' on' : ''));
      const top = el('div', 'trend-top');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = picked.includes(card.id);
      cb.onchange = () => {
        if (!cur) { toast('先打开或新建一个短篇'); cb.checked = false; return; }
        cur.trends = cur.trends || [];
        if (cb.checked) {
          if (cur.trends.length >= 3) { toast('最多选 3 个方向，组合才有聚焦'); cb.checked = false; return; }
          if (!cur.trends.includes(card.id)) cur.trends.push(card.id);
        }
        else cur.trends = cur.trends.filter(x => x !== card.id);
        persist(); render();
      };
      top.appendChild(cb);
      top.appendChild(el('div', 'trend-name', card.name));
      box.appendChild(top);

      const meta = el('div', 'trend-meta');
      (card.parts || []).forEach(p => meta.appendChild(el('span', 'chip', p)));
      box.appendChild(meta);

      const dl = el('dl', 'trend-dl');
      [['内核', card.core], ['钩子', card.hook], ['情绪', card.emotion], ['易崩', card.risk]].forEach(([k, v]) => {
        if (!v) return;
        dl.appendChild(el('dt', '', k));
        dl.appendChild(el('dd', '', v));
      });
      box.appendChild(dl);

      const foot = el('div', 'trend-foot');
      if (card.src) foot.appendChild(el('span', 'src', card.src + (card.srcDate ? ' · ' + card.srcDate : '')));
      const edit = el('button', 'mini', '编辑');
      edit.onclick = () => openTrendEdit(card);
      const del = el('button', 'mini danger', '删除');
      del.onclick = () => {
        if (!confirm('删除方向「' + card.name + '」？')) return;
        TRENDS.remove(card.id);
        render();
      };
      foot.appendChild(edit); foot.appendChild(del);
      box.appendChild(foot);
      stage.appendChild(box);
    });
    stage.appendChild(el('div', 'pad'));
  }

  function openTrendEdit(card) {
    const f = (label, key, rows) => `
      <div class="field"><label>${label}</label>${rows
        ? `<textarea id="tf_${key}" rows="${rows}">${esc(card[key] || '')}</textarea>`
        : `<input id="tf_${key}" value="${esc(card[key] || '')}">`}</div>`;
    sheet(`<h2>编辑方向 <button class="close">✕</button></h2>
      ${f('名称', 'name')}
      ${f('组成（用 / 分隔）', 'parts')}
      ${f('内核', 'core', 2)}
      ${f('钩子', 'hook', 2)}
      ${f('情绪走向', 'emotion')}
      ${f('篇幅（s/m/l）', 'best')}
      ${f('易写崩', 'risk', 2)}
      <div class="sheet-acts"><button class="primary-btn" id="tfSave">保存</button></div>
    `, (body) => {
      $('#tfSave', body).onclick = () => {
        const g = (k) => ($('#tf_' + k, body) || {}).value || '';
        const parts = g('parts').trim();
        const c2 = Object.assign({}, card, {
          name: g('name').trim(),
          parts: typeof parts === 'string' ? parts.split(/[\/、,，]/).map(x => x.trim()).filter(Boolean) : parts,
          core: g('core').trim(), hook: g('hook').trim(), emotion: g('emotion').trim(),
          best: g('best').trim(), risk: g('risk').trim()
        });
        if (!c2.name) { toast('名称不能为空'); return; }
        TRENDS.upsert(c2);
        closeSheet();
        render();
        toast('已保存');
      };
    });
  }

  /* 粘贴新课堂文章 -> AI 拆成方向卡 */
  function openTrendImport() {
    sheet(`<h2>导入作家课堂 <button class="close">✕</button></h2>
      <div class="field"><label>文章链接（可选，能填就自动抓正文）</label>
        <input id="tiUrl" placeholder="https://fanqienovel.com/writer/zone/article/…"></div>
      <div class="field"><label>或直接粘贴正文</label>
        <textarea id="tiText" rows="8" placeholder="把作家课堂那篇文章的正文整段粘进来…"></textarea></div>
      <div class="err" id="tiMsg" hidden></div>
      <div class="sheet-acts">
        <button class="ghost-btn" id="tiFetch">抓取链接</button>
        <button class="primary-btn" id="tiRun">拆成方向卡</button>
      </div>
    `, (body) => {
      const msg = $('#tiMsg', body);
      const say = (t, ok) => { msg.hidden = false; msg.textContent = t; msg.className = ok ? 'ok-box' : 'err'; };
      $('#tiFetch', body).onclick = async () => {
        const u = $('#tiUrl', body).value.trim();
        if (!u) { say('先填链接'); return; }
        say('正在抓取…', true);
        try {
          const r = await fetch(u, { mode: 'cors' });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const html = await r.text();
          const p = TRENDS.parseArticleHTML(html);
          if (!p.text) throw new Error('没解析出正文');
          $('#tiText', body).value = p.text;
          say('已抓取：' + p.title + '（' + p.text.length + ' 字）', true);
        } catch (e) {
          say('抓取失败：' + e.message + '\n\n浏览器跨域限制，请手动复制正文粘到下面。', false);
        }
      };
      $('#tiRun', body).onclick = async () => {
        let text = $('#tiText', body).value.trim();
        if (!text) { say('没有正文，先抓取或粘贴'); return; }
        if (!Store.cfg().apiKey) { say('先去设置里填 API Key'); return; }
        closeSheet();
        await extractTrends(text);
      };
    });
  }

  /* 调 AI 把文章拆成方向卡 */
  async function extractTrends(articleText) {
    const P = PROMPTS.get();
    const c = el('div', 'card');
    c.id = 'extractCard';
    c.appendChild(el('h3', '', '正在拆解方向…'));
    const pre = el('div', 'doc streaming');
    c.appendChild(pre);
    stage.innerHTML = '';
    stage.appendChild(c);
    $('#dock').classList.add('empty');
    try {
      const out = await API.chat({
        messages: API.buildMessages(P.system, PROMPTS.fill(P.trendExtract, { article: articleText.slice(0, 12000) })),
        onDelta: (d, full) => { pre.textContent = full; },
        temperature: 0.3
      });
      const cards = parseTrendCards(out);
      if (!cards.length) throw new Error('没有解析出方向卡，原文：' + out.slice(0, 200));
      cards.forEach(k => TRENDS.upsert(k));
      toast('已导入 ' + cards.length + ' 个方向');
      render();
    } catch (e) {
      stage.innerHTML = '';
      const c2 = el('div', 'card');
      c2.appendChild(el('h3', '', '拆解失败'));
      c2.appendChild(el('div', 'err', e.message));
      const back = el('button', 'primary-btn', '返回方向库');
      back.onclick = () => render();
      c2.appendChild(back);
      stage.appendChild(c2);
    }
  }

  function parseTrendCards(text) {
    const blocks = text.split(/===方向===/).slice(1);
    const out = [];
    blocks.forEach(b => {
      const body = b.split(/---方向结束---/)[0] || b;
      const g = (k) => {
        const m = body.match(new RegExp(k + '[:：]\\s*(.+)'));
        return m ? m[1].trim() : '';
      };
      const name = g('名称');
      if (!name) return;
      const parts = g('组成').split(/[\/、,，]/).map(x => x.trim()).filter(Boolean);
      out.push({
        id: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        src: '作家课堂（导入）',
        srcDate: new Date().toISOString().slice(0, 10),
        name, parts,
        core: g('内核'), hook: g('钩子'), emotion: g('情绪'),
        best: g('篇幅') || 's,m', risk: g('易崩'),
        on: true
      });
    });
    return out;
  }

  /* 检查是否有新的课堂文章（跨域会被拦，给出降级提示） */
  async function checkTrendUpdates() {
    const ids = TRENDS.knownIds();
    toast('正在检查…');
    let ok = 0, blocked = 0;
    for (const id of ids.slice(-5)) {
      const r = await TRENDS.probe(id);
      if (r && r.ok) ok++; else blocked++;
    }
    if (!blocked) toast('检查完成，没有新的文章');
    else openTrendImport();
  }

  /* ===== ⑥ 人工修改：左编辑 / 右定稿，深色工作台 ===== */
  function renderManual(root) {
    const s = cur.steps.manual;
    s.parts = s.parts || null;

    // AI 原文：永远不动，右边只显示它
    const aiText = Engine.cur(cur, 'polish') || Engine.joinDraft(cur) || '';
    // 初次进入：把 AI 原文装进编辑区（方便直接改，省去复制）
    if (s.editor === '' || s.editor === undefined) {
      s.editor = aiText;
      s.base = aiText;
      persist();
    }

    const desk = el('div', 'desk');
    root.appendChild(desk);

    /* 左：编辑区 */
    const left = el('div', 'desk-pane');
    const lh = el('div', 'desk-head');
    lh.appendChild(el('span', 'desk-title', '✎ 人工编辑区（改完记得复制）'));
    const lcount = el('span', 'desk-count', '');
    lh.appendChild(lcount);
    left.appendChild(lh);

    const ta = el('textarea', 'desk-editor');
    ta.value = s.editor || '';
    ta.spellcheck = false;
    ta.placeholder = '定稿内容会出现在这里，直接改就行。改动自动保存。';
    left.appendChild(ta);

    const updCount = () => {
      const t = ta.value;
      const now = Engine.countWords(t);
      const base = Engine.countWords(s.base || '');
      const diff = now - base;
      lcount.textContent = now + ' 字' + (diff ? '（' + (diff > 0 ? '+' : '') + diff + '）' : ' · 未改动');
    };
    updCount();

    let saveT = null;
    ta.oninput = () => {
      clearTimeout(saveT);
      lcount.textContent = Engine.countWords(ta.value) + ' 字';
      saveT = setTimeout(() => {
        s.editor = ta.value;
        s.lastSave = Date.now();
        persist();
        updCount();
      }, 400);
    };

    /* 右：定稿显示 */
    const right = el('div', 'desk-pane desk-read');
    const rh = el('div', 'desk-head');
    rh.appendChild(el('span', 'desk-title', '📖 AI 原文（只读参考）'));
    const rn = el('span', 'desk-count', '');
    rh.appendChild(rn);
    right.appendChild(rh);
    const view = el('div', 'desk-doc');
    right.appendChild(view);

    function refreshRight() {
      view.textContent = aiText;             // 永远是 AI 原文，不跟随左侧
      rn.textContent = Engine.countWords(aiText) + ' 字';
    }
    refreshRight();

    desk.appendChild(left);
    desk.appendChild(right);

    /* 工具栏 */
    const bar = el('div', 'desk-tools');
    const bFind = el('button', 'dbtn', '替换…');
    bFind.onclick = () => openReplace(ta, refreshRight);
    const bSave = el('button', 'dbtn', '保存为新版本');
    bSave.onclick = () => {
      const old = s.editor;
      if (!old.trim()) { toast('编辑区是空的'); return; }
      s.versions = s.versions || [];
      s.versions.unshift({ text: old, at: Date.now() });
      s.base = old;
      s.status = 'ready';
      persist();
      updCount();
      toast('已保存为新版本');
      render();
    };
    const bCopy = el('button', 'dbtn', '复制全文');
    bCopy.onclick = () => copy(ta.value);
    const bReset = el('button', 'dbtn danger', '恢复成 AI 原文');
    bReset.onclick = () => {
      if (!confirm('把编辑区恢复成 AI 原文？当前修改会丢失（已保存的版本不受影响）。')) return;
      s.editor = aiText;
      persist(); render();
    };
    bar.appendChild(bFind);
    bar.appendChild(bSave);
    bar.appendChild(bCopy);
    bar.appendChild(bReset);

    if (s.versions && s.versions.length) {
      const bHist = el('button', 'dbtn', '历史（' + s.versions.length + '）');
      bHist.onclick = () => {
        sheet('<h2>人工修改历史 <button class="close">✕</button></h2>' +
          s.versions.map((v, i) =>
            '<div class="hist-row"><span>' + fmtTime(v.at) + ' · ' + Engine.countWords(v.text) + '字</span>' +
            '<button class="mini" data-i="' + i + '">载入</button></div>'
          ).join('') +
          '<div class="sheet-acts"></div>',
          (body) => {
            body.querySelectorAll('[data-i]').forEach(btn => {
              btn.onclick = () => {
                const i = +btn.dataset.i;
                s.editor = s.versions[i].text;
                s.base = s.editor;
                persist(); closeSheet(); render();
                toast('已载入');
              };
            });
          });
      };
      bar.appendChild(bHist);
    }
    root.insertBefore(bar, desk.nextSibling);

    app.manualTA = ta;
  }

  /* 正文某节的手动编辑：直接改当前稿，不新增稿 */
  function openPartEditor(card, pre, pt, sel, idx) {
    let ed = card.querySelector('.part-editor');
    if (ed) {
      const v = pt.versions[pt.sel];
      if (v) v.body = ed.value;
      Store.save(cur); render();
      return;
    }
    if (!pt || !pt.versions[sel]) { toast('这一节还没写'); return; }
    ed = el('textarea', 'manual-editor part-editor');
    ed.value = pt.versions[sel].body;
    pre.style.display = 'none';
    card.insertBefore(ed, pre);
    ed.focus();
    let t = null;
    ed.oninput = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        pt.versions[pt.sel].body = ed.value;
        Store.save(cur);
      }, 400);
    };
    const btn = [...card.querySelectorAll('.doc-ops .mini')].find(b => b.textContent === '手动编辑');
    if (btn) btn.textContent = '完成编辑';
  }

  /* 查找替换 */
  function openReplace(ta, after) {
    sheet(`<h2>查找替换 <button class="close">✕</button></h2>
      <div class="field"><label>查找</label><input id="rpFind" placeholder="要替换的文字"></div>
      <div class="field"><label>替换为</label><input id="rpTo" placeholder="留空则删除"></div>
      <div class="err" id="rpMsg" hidden></div>
      <div class="sheet-acts"><button class="primary-btn" id="rpAll">全部替换</button></div>
    `, (b) => {
      $('#rpAll', b).onclick = () => {
        const f = $('#rpFind', b).value;
        const t = $('#rpTo', b).value;
        if (!f) { $('#rpMsg', b).hidden = false; $('#rpMsg', b).textContent = '查找内容不能为空'; return; }
        const n = ta.value.split(f).length - 1;
        if (!n) { $('#rpMsg', b).hidden = false; $('#rpMsg', b).textContent = '没找到「' + f + '」'; return; }
        ta.value = ta.value.split(f).join(t);
        ta.dispatchEvent(new Event('input'));
        closeSheet();
        toast('已替换 ' + n + ' 处');
        if (after) after();
      };
    });
  }

  /* ===== 导语区（正文步骤顶部的独立区块） ===== */
  function renderLeadCard(root) {
    const d = cur.steps.draft;
    d.lead = d.lead || '';
    d.leadVersions = d.leadVersions || [];

    const c = el('div', 'card lead-card');
    const h = el('h3', '', '导语');
    const cnt = Engine.countWords(d.lead);
    h.appendChild(el('span', 'tag', cnt ? cnt + ' 字' : '未写'));
    c.appendChild(h);
    c.appendChild(el('div', 'hint', '放在正文前面的引子，150-300 字。一行一句，情绪只压不放，最后一句留钩子。'));

    // 参考正文开关
    const hasDraft = (d.parts || []).some(function (x, i) { return (Engine.partBody(cur, i) || '').trim(); });
    const sw = el('label', 'switch-row lead-sw');
    const cb = el('input'); cb.type = 'checkbox';
    cb.checked = d.useDraftRef !== false;
    cb.disabled = !hasDraft;
    cb.onchange = () => { d.useDraftRef = cb.checked; Store.save(cur); render(); };
    sw.appendChild(cb);
    sw.appendChild(el('span', '', hasDraft
      ? '生成导语时参考已写好的正文' + (d.useDraftRef === false ? '（已关闭）' : '')
      : '生成导语时参考正文（正文还没写，暂不可用）'));
    c.appendChild(sw);

    if (d.leadVersions.length) {
      const vt = el('div', 'vers');
      d.leadVersions.forEach((v, i) => {
        const t = el('button', 'ver-tab' + (i === d.leadSel ? ' on' : ''), '导语 ' + (i + 1));
        t.onclick = () => {
          flushEdits();
          d.leadSel = i;
          d.lead = d.leadVersions[i].text;
          Store.save(cur); render();
        };
        if (d.leadVersions.length > 1) {
          const x = el('span', 'ver-x', '×');
          x.title = '删除这一稿';
          x.onclick = (ev) => {
            ev.stopPropagation();
            if (!confirm('删除「导语 ' + (i + 1) + '」？删了就找不回来了。')) return;
            d.leadVersions.splice(i, 1);
            if (d.leadSel >= d.leadVersions.length) d.leadSel = d.leadVersions.length - 1;
            d.lead = d.leadVersions[d.leadSel] ? d.leadVersions[d.leadSel].text : '';
            Store.save(cur); render();
            toast('已删除导语 ' + (i + 1));
          };
          t.appendChild(x);
        }
        vt.appendChild(t);
      });
      c.appendChild(vt);
    }

    const view = el('div', 'doc lead-doc');
    view.textContent = d.lead || '还没写导语。点下方「生成导语」，一次给 3 个候选。';
    if (!d.lead) view.style.color = '#6e6b78';
    c.appendChild(view);

    const ops = el('div', 'doc-ops');
    const b1 = el('button', 'mini', '✧ 生成导语');
    b1.onclick = () => doLead('fresh');
    const b2 = el('button', 'mini', '✎ 按意见改');
    b2.onclick = () => doLead('revise');
    const b3 = el('button', 'mini fit-btn', '✧ 导语诊断');
    b3.onclick = () => doLeadFit();
    const b4 = el('button', 'mini', '编辑');
    b4.onclick = () => toggleLeadEdit(c, view, d);
    const b5 = el('button', 'mini', '复制');
    b5.onclick = () => copy(d.lead);
    ops.appendChild(b1); ops.appendChild(b2); ops.appendChild(b3); ops.appendChild(b4); ops.appendChild(b5);
    if (d.lead) {
      const b6 = el('button', 'mini danger', '清除');
      b6.onclick = () => {
        if (!confirm('清空导语？')) return;
        d.lead = ''; Store.save(cur); render();
      };
      ops.appendChild(b6);
    }
    c.appendChild(ops);

    if (d.leadFit) {
      const fb = el('div', 'fit-body');
      parseFit(d.leadFit.text).forEach(b => {
        const sec = el('div', 'fit-sec');
        sec.appendChild(el('div', 'fit-h', b.title));
        b.lines.forEach(l => sec.appendChild(el('div', 'fit-li', l)));
        fb.appendChild(sec);
      });
      const wrap = el('div', 'lead-fit');
      wrap.appendChild(fb);
      c.appendChild(wrap);
    }

    root.appendChild(c);
  }

  function toggleLeadEdit(card, view, d) {
    let ed = card.querySelector('.lead-editor');
    if (ed) {
      d.lead = ed.value;
      Store.save(cur); render();
      return;
    }
    ed = el('textarea', 'lead-editor');
    ed.value = d.lead || '';
    ed.rows = 10;
    view.style.display = 'none';
    card.insertBefore(ed, view);
    ed.focus();
  }

  async function doLead(mode) {
    if (busy || !cur) return;
    if (!Store.cfg().apiKey) { openSettings(); toast('先填 API Key'); return; }
    const d = cur.steps.draft;
    flushEdits();
    if (mode === 'revise' && !(d.feedback || '').trim()) {
      toast('先在右边写审核意见，说明导语要往哪改');
      const ta = $('.review textarea');
      if (ta) { ta.focus(); ta.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      return;
    }
    const P = PROMPTS.get();
    const t = Engine.tierInfo(cur);
    setBusy(mode === 'revise' ? '正在按意见改导语' : '正在生成导语', 'draft');
    try {
      const out = await API.chat({
        messages: API.buildMessages(P.system, PROMPTS.fill(P.lead, {
          topic: window.pickedTopic ? window.pickedTopic() : Engine.cur(cur, 'topic'),
          setting: Engine.cur(cur, 'setting'),
          outline: Engine.cur(cur, 'outline'),
          brief: Engine.briefText(cur.brief),
          draftRef: leadDraftRef(d),
          feedback: (d.feedback || '').trim() ? '作者的意见（必须照改）：\n' + d.feedback : ''
        })),
        onDelta: (x, full) => { busy.text = full; tickDock(); },
        signal: busy.ctrl.signal
      });
      const cands = parseLeads(out);
      if (!cands.length) throw new Error('没有解析出导语，原文：' + out.slice(0, 160));
      cands.forEach(txt => d.leadVersions.unshift({ text: txt, at: Date.now() }));
      if (d.leadVersions.length > 12) d.leadVersions.length = 12;
      d.lead = cands[0];
      d.leadSel = 0;
      Store.save(cur);
      endBusy();
      toast('已生成 ' + cands.length + ' 个导语，点上方标签切换');
    } catch (e) { endBusy(e); }
  }

  /* 生成导语时是否参考已写好的正文（受开关控制） */
  function leadDraftRef(d) {
    if (d.useDraftRef === false) return '';
    const body = (d.parts || []).map(function (x, i) { return { title: x && x.title, body: Engine.partBody(cur, i) }; }).filter(x => x.body && x.body.trim());
    if (!body.length) return '';
    const text = body.map(x => x.title + '\n' + x.body).join('\n\n').trim();
    const cut = text.slice(0, 6000);
    return '已经写好的正文（请从中提炼：找一个最有冲击力的句子或场景作为导语的第一句，'
      + '把正文里已经埋好的伏笔用上；但**不要把正文直接改写成导语**，导语要独立成立）：\n'
      + cut;
  }


  function parseLeads(text) {
    const out = [];
    const re = /===导语\s*\d+===([\s\S]*?)---导语结束---/g;
    let m;
    while ((m = re.exec(text))) {
      const t = m[1].trim();
      if (t) out.push(t);
    }
    if (!out.length) {
      const t = String(text).trim();
      if (t && !t.startsWith('===导语')) out.push(t);
    }
    return out;
  }

  async function doLeadFit() {
    if (busy || !cur) return;
    if (!Store.cfg().apiKey) { openSettings(); return; }
    const d = cur.steps.draft;
    if (!d.lead || !d.lead.trim()) { toast('先写导语'); return; }
    flushEdits();
    const P = PROMPTS.get();
    setBusy('正在诊断导语', 'draft');
    try {
      const out = await API.chat({
        messages: API.buildMessages(P.system, PROMPTS.fill(P.leadFit, {
          lead: d.lead,
          outline: Engine.cur(cur, 'outline'),
          feedback: ''
        })),
        onDelta: (x, full) => { busy.text = full; tickDock(); },
        signal: busy.ctrl.signal
      });
      d.leadFit = { text: out.trim(), at: Date.now() };
      Store.save(cur);
      endBusy();
    } catch (e) { endBusy(e); }
  }

  /* ===== 草稿本：随时打开的自由写作窗口 ===== */
  function openDraft() {
    flushEdits();
    // 按项目存：一个项目一本草稿；没项目则存公共草稿
    const pid = (cur && cur.id) || '_global';
    const key = 'ts_drafts_v1';
    const readAll = () => { try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch (e) { return {}; } };
    const all = readAll();
    const d = all[pid] || { text: '', at: 0, notes: '' };
    const projName = (cur && cur.title) || '公共草稿';

    // 草稿列表（可新建多张纸）
    if (!Array.isArray(d.sheets)) {
      d.sheets = [{ id: 's1', name: '草稿 1', text: d.text || '' }];
      d.active = 's1';
    }
    const save = () => {
      all[pid] = d;
      localStorage.setItem(key, JSON.stringify(all));
    };

    let active = d.sheets.find(x => x.id === d.active) || d.sheets[0];
    d.active = active.id;

    sheet(`
      <h2>📝 草稿本 <span class="dr-proj">${esc(projName)}</span><button class="close">✕</button></h2>
      <div class="dr-bar">
        <div class="dr-tabs" id="drTabs"></div>
        <button class="mini" id="drNew">＋ 新草稿</button>
      </div>
      <textarea class="dr-editor" id="drEditor" placeholder="随便写。想到什么写什么，不会影响正文。"></textarea>
      <div class="dr-foot">
        <span class="dr-count" id="drCount">0 字</span>
        <span class="dr-hint">自动保存 · 只存在本机</span>
        <div class="dr-acts">
          <button class="mini" id="drCopy">复制</button>
          <button class="mini" id="drToFb">写到审核意见</button>
          <button class="mini danger" id="drDel">删除这张</button>
        </div>
      </div>
    `, (body) => {
      const ta = $('#drEditor', body);
      const tabs = $('#drTabs', body);
      const cnt = $('#drCount', body);

      const drawTabs = () => {
        tabs.innerHTML = '';
        d.sheets.forEach(s => {
          const b = el('button', 'dr-tab' + (s.id === active.id ? ' on' : ''), s.name || '草稿');
          b.onclick = () => {
            active.text = ta.value;
            save();
            active = s; d.active = s.id; save();
            ta.value = s.text || '';
            drawTabs(); upd();
            ta.focus();
          };
          tabs.appendChild(b);
        });
      };
      const upd = () => { cnt.textContent = Engine.countWords(ta.value) + ' 字'; };

      ta.value = active.text || '';
      upd(); drawTabs();

      let t = null;
      ta.oninput = () => {
        cnt.textContent = Engine.countWords(ta.value) + ' 字';
        clearTimeout(t);
        t = setTimeout(() => { active.text = ta.value; save(); }, 350);
      };

      $('#drNew', body).onclick = () => {
        active.text = ta.value; save();
        const n = { id: 's' + Date.now().toString(36), name: '草稿 ' + (d.sheets.length + 1), text: '' };
        d.sheets.push(n); d.active = n.id; active = n; save();
        ta.value = ''; drawTabs(); upd(); ta.focus();
      };
      $('#drCopy', body).onclick = () => copy(ta.value);
      $('#drToFb', body).onclick = () => {
        if (!cur) { toast('先打开一个项目'); return; }
        if (!ta.value.trim()) { toast('草稿是空的'); return; }
        const s = cur.steps[cur.step];
        s.feedback = (s.feedback ? s.feedback + '\n' : '') + ta.value.trim();
        persist();
        closeSheet(); render();
        toast('已写进「' + STEP_NAME[cur.step] + '」的审核意见');
      };
      $('#drDel', body).onclick = () => {
        if (d.sheets.length <= 1) { toast('至少留一张'); return; }
        if (!confirm('删除「' + active.name + '」？')) return;
        d.sheets = d.sheets.filter(x => x.id !== active.id);
        active = d.sheets[0]; d.active = active.id; save();
        ta.value = active.text || ''; drawTabs(); upd();
      };

      // 关窗时兜底保存
      const orig = closeSheet;
      window.__draftFlush = () => { if (active) { active.text = ta.value; save(); } };
    });
  }

  /* ===== 整篇逻辑检查（报告保存 / 查看 / 删除） ===== */
  function parseCheckReport(text) {
    const out = { verdict: '', problems: [], rest: [] };
    if (!text) return out;
    const vm = text.match(/【总体判断】\s*([\s\S]*?)(?=\n【|$)/);
    if (vm) out.verdict = vm[1].trim();

    const re = /===问题===([\s\S]*?)---问题结束---/g;
    let m;
    while ((m = re.exec(text))) {
      const body = m[1];
      const g = (k) => {
        const mm = body.match(new RegExp(k + '[:：]\\s*([^\\n]+)'));
        return mm ? mm[1].trim() : '';
      };
      const sev = g('严重程度');
      const prob = g('问题');
      if (!prob || /^没发现/.test(prob.replace(/^[，,。\s]+/, ''))) continue;
      out.problems.push({
        level: sev || '中',
        problem: prob,
        evidence: g('证据'),
        cause: g('原因归属'),
        fix: g('怎么改')
      });
    }
    // 剩下两段
    [['大纲层面的问题', 'outline'], ['正文层面的问题', 'draft']].forEach(([k, key]) => {
      const mm = text.match(new RegExp('【' + k + '】\\s*([\\s\\S]*?)(?=\\n【|$)'));
      if (mm && mm[1].trim()) out.rest.push({ title: k, text: mm[1].trim(), key });
    });
    return out;
  }

  function causeTag(cause) {
    if (/大纲/.test(cause) && /正文|两者|都/.test(cause)) return { t: '两者都有', cls: 'both' };
    if (/大纲/.test(cause)) return { t: '大纲本身', cls: 'outline' };
    if (/正文/.test(cause)) return { t: '写正文时', cls: 'draft' };
    return { t: cause || '未判断', cls: '' };
  }

  async function doStoryCheck() {
    if (busy || !cur) return;
    if (!Store.cfg().apiKey) { openSettings(); toast('先填 API Key'); return; }
    const d = cur.steps.draft;
    const draftText = Engine.joinDraft(cur);
    if (!draftText.trim()) { toast('正文还没写'); return; }
    flushEdits();
    const P = PROMPTS.get();
    setBusy('正在检查整篇逻辑', 'draft');
    try {
      const out = await API.chat({
        messages: API.buildMessages(P.system, PROMPTS.fill(P.storyCheck, {
          setting: Engine.cur(cur, 'setting'),
          outline: Engine.cur(cur, 'outline'),
          draft: draftText.slice(0, 14000),
          feedback: ''
        })),
        onDelta: (x, full) => { busy.text = full; tickDock(); },
        signal: busy.ctrl.signal
      });
      cur.storyChecks = cur.storyChecks || [];
      cur.storyChecks.unshift({ id: 'c' + Date.now().toString(36), text: out.trim(), at: Date.now() });
      if (cur.storyChecks.length > 10) cur.storyChecks.length = 10;
      Store.save(cur);
      endBusy();
      toast('逻辑检查完成');
      openCheckSheet(cur.storyChecks[0]);
    } catch (e) { endBusy(e); }
  }

  function openCheckSheet(rec) {
    if (!rec) return;
    const r = parseCheckReport(rec.text);
    const sevCls = (s) => /高/.test(s) ? 'hi' : /中/.test(s) ? 'mid' : 'lo';
    let html = '<h2>整篇逻辑检查 <button class="close">✕</button></h2>';
    html += '<div class="chk-time">' + fmtTime(rec.at) + '</div>';
    if (r.verdict) html += '<div class="chk-verdict">' + esc(r.verdict) + '</div>';

    if (!r.problems.length) {
      html += '<div class="chk-empty">没发现逻辑问题</div>';
    } else {
      html += '<div class="chk-list">';
      r.problems.forEach((p, i) => {
        const ct = causeTag(p.cause);
        html += '<div class="chk-item lv-' + sevCls(p.level) + '">';
        html += '<div class="chk-head"><span class="chk-sev">' + esc(p.level) + '</span>' +
          '<span class="chk-idx">问题 ' + (i + 1) + '</span>' +
          '<span class="chk-cause ' + ct.cls + '">' + esc(ct.t) + '</span></div>';
        html += '<div class="chk-prob">' + esc(p.problem) + '</div>';
        if (p.evidence) html += '<div class="chk-row"><b>证据</b>' + esc(p.evidence) + '</div>';
        if (p.fix) html += '<div class="chk-row"><b>怎么改</b>' + esc(p.fix) + '</div>';
        html += '</div>';
      });
      html += '</div>';
    }
    r.rest.forEach(sec => {
      if (/^没发现/.test(sec.text.trim())) return;
      html += '<div class="chk-sec"><div class="chk-h">' + esc(sec.title) + '</div><div class="chk-t">' +
        esc(sec.text) + '</div></div>';
    });
    html += '<div class="sheet-acts">' +
      '<button class="ghost-btn" id="chkCopy">复制报告</button>' +
      '<button class="ghost-btn" id="chkToFb">写进审核意见</button>' +
      '<button class="ghost-btn danger" id="chkDel">删除这份报告</button>' +
      '<button class="primary-btn" id="chkAgain">重新检查</button></div>';

    sheet(html, (body) => {
      $('#chkCopy', body).onclick = () => copy(rec.text);
      $('#chkToFb', body).onclick = () => {
        const s = cur.steps.draft;
        s.feedback = (s.feedback ? s.feedback + '\n' : '') + '【逻辑检查】\n' + rec.text;
        Store.save(cur); closeSheet(); render(); toast('已写进审核意见');
      };
      $('#chkDel', body).onclick = () => {
        if (!confirm('删除这份检查报告？删了就找不回来了。')) return;
        deleteCheck(rec.id);
        closeSheet();
        toast('已删除');
      };
      $('#chkAgain', body).onclick = () => { closeSheet(); doStoryCheck(); };
    });
  }

  function deleteCheck(id) {
    cur.storyChecks = (cur.storyChecks || []).filter(x => x.id !== id);
    Store.save(cur);
    render();
  }

  function openCheckList() {
    const list = cur.storyChecks || [];
    if (!list.length) { toast('还没有检查报告'); return; }
    let html = '<h2>逻辑检查报告 <button class="close">✕</button></h2>';
    list.forEach((rec, i) => {
      const r = parseCheckReport(rec.text);
      const hi = r.problems.filter(p => /高/.test(p.level)).length;
      html += '<div class="chk-item chk-item-mini">' +
        '<div class="chk-head"><span class="chk-idx">' + fmtTime(rec.at) + '</span>' +
        '<span class="chk-cause">问题 ' + r.problems.length + ' 个' + (hi ? '（严重 ' + hi + '）' : '') + '</span></div>' +
        '<div class="chk-prob">' + esc(r.verdict || rec.text.slice(0, 40)) + '</div>' +
        '<div class="sheet-acts"><button class="mini" data-open="' + i + '">查看</button>' +
        '<button class="mini danger" data-del="' + i + '">删除</button></div></div>';
    });
    sheet(html, (body) => {
      body.querySelectorAll('[data-open]').forEach(b => {
        b.onclick = () => { closeSheet(); openCheckSheet(cur.storyChecks[+b.dataset.open]); };
      });
      body.querySelectorAll('[data-del]').forEach(b => {
        b.onclick = () => {
          if (!confirm('删除这份检查报告？')) return;
          const idx = +b.dataset.del;
          const id = cur.storyChecks[idx].id;
          closeSheet(); deleteCheck(id); toast('已删除');
        };
      });
    });
  }

  /* 正文页的「逻辑检查」卡片 */
  function renderCheckCard(root) {
    const list = (cur && cur.storyChecks) || [];
    const c = el('div', 'card chk-card');
    const h = el('h3', '', '整篇逻辑检查');
    h.appendChild(el('span', 'tag', list.length ? list.length + ' 份报告' : '未检查'));
    c.appendChild(h);
    c.appendChild(el('div', 'hint', '把全部小节 + 大纲 + 设定放一起检查，找出矛盾并判断问题出在大纲还是正文。'));
    const ops = el('div', 'doc-ops');
    const b1 = el('button', 'mini fit-btn', '✧ 检查整篇逻辑');
    b1.onclick = doStoryCheck;
    ops.appendChild(b1);
    if (list.length) {
      const b2 = el('button', 'mini', '查看报告（' + list.length + '）');
      b2.onclick = openCheckList;
      const b3 = el('button', 'mini', '最新一份');
      b3.onclick = () => openCheckSheet(list[0]);
      ops.appendChild(b2); ops.appendChild(b3);
    }
    c.appendChild(ops);

    if (list.length) {
      const r = parseCheckReport(list[0].text);
      const line = el('div', 'chk-summary');
      line.textContent = (r.verdict || '（无总体判断）').slice(0, 80);
      c.appendChild(line);
    }
    root.appendChild(c);
  }

  /* ===== 空状态 ===== */
  function renderEmpty() {
    stage.innerHTML = '';
    const c = el('div', 'card empty-home');
    c.appendChild(el('h3', '', '还没有打开任何项目'));
    const b = el('button', 'primary-btn', '新建一个短篇');
    b.onclick = () => {
      const p = newProject();
      Store.save(p); Store.setCurrent(p.id); cur = p; view = 'project'; render();
    };
    c.appendChild(b);
    stage.appendChild(c);
  }

  /* ===== 事件绑定 ===== */
  $('#btnHome').onclick = () => {
    if (busy) { toast('正在生成，先停一下'); return; }
    if (view === 'home') { view = cur ? 'project' : 'home'; render(); return; }
    if (view === 'trends' || view === 'settings') {
      // 从项目里进来的，就回项目；否则回首页
      const back = navFrom.view || (cur ? 'project' : 'home');
      navFrom.view = null;
      flushEdits();
      view = back;
      render();
      return;
    }
    flushEdits();
    view = 'home';
    render();
  };
  $('#btnSet').onclick = openSettings;
  $('#btnDraft').onclick = openDraft;
  $('#btnExport').onclick = openExport;
  els.bGen.onclick = () => {
    if (!cur) return;
    if (cur.step === 'draft') return doDraftPart(cur.steps.draft.partIdx || 0, { mode: 'fresh' });
    if (cur.step === 'polish') return doPolishChunks({ mode: 'fresh' });
    doGen(cur.step);
  };
  els.bRegen.onclick = doRegen;
  els.bApprove.onclick = doApprove;
  els.bStop.onclick = () => {
    if (busy) { busy.ctrl.abort(); toast('已停止'); }
  };

  window.pickedTopic = topicForNext;

  // 暴露给 Engine.autoDraft 的界面句柄

  /* 启动：确保弹层/遮罩/提示都处于关闭状态 */
  $('#sheet').hidden = true;
  $('#sheet').classList.add('hide');
  $('#toast').hidden = true;
  lockScroll(false);

  /* 启动 */
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  /* ===== 项目首页 ===== */
  function renderHome() {
    stage.innerHTML = '';
    const top = el('div', 'home-top');
    const nb = el('button', 'primary-btn', '＋ 新建短篇');
    nb.onclick = () => {
      const p = newProject();
      Store.save(p); Store.setCurrent(p.id);
      cur = p; view = 'project'; render();
      setTimeout(() => { if (!Store.cfg().apiKey) openSettings(); }, 300);
    };
    top.appendChild(nb);
    const imp = el('button', 'ghost-btn', '导入备份');
    imp.onclick = importBackup;
    top.appendChild(imp);
    const tr = el('button', 'ghost-btn', '热门方向');
    tr.onclick = openTrends;
    top.appendChild(tr);
    stage.appendChild(top);

    const list = Store.projects();
    if (!list.length) {
      const e = el('div', 'card empty-home');
      e.appendChild(el('h3', '', '还没有项目'));
      e.appendChild(el('div', 'hint', '点「新建短篇」开始。流程：选题 → 设定 → 大纲 → 正文 → 润色，每一步 AI 出稿、你审核、写意见、再改。'));
      stage.appendChild(e);
      return;
    }
    const w = el('div', 'plist');
    list.forEach(p => {
      const it = el('div', 'pitem');
      it.appendChild(el('div', 'pt', p.title));
      const m = el('div', 'pm');
      const t = Engine.tierInfo(p);
      m.appendChild(el('span', '', t.name + ' · 目标' + t.words + '字'));
      m.appendChild(el('span', '', '当前：' + STEP_NAME[p.step]));
      m.appendChild(el('span', '', '更新 ' + fmtTime(p.updatedAt || p.createdAt)));
      it.appendChild(m);
      const a = el('div', 'pa');
      const open = el('button', 'mini', '打开');
      open.onclick = () => { Store.setCurrent(p.id); cur = window.migrateProject ? window.migrateProject(Store.get(p.id)) : Store.get(p.id); view = 'project'; render(); };
      const ren = el('button', 'mini', '重命名');
      ren.onclick = () => {
        const n = prompt('项目名称', p.title);
        if (n && n.trim()) { const q = Store.get(p.id); q.title = n.trim(); Store.save(q); render(); }
      };
      const dup = el('button', 'mini', '复制');
      dup.onclick = () => {
        const q = JSON.parse(JSON.stringify(Store.get(p.id)));
        q.id = uid(); q.title = p.title + ' 副本'; q.createdAt = Date.now();
        Store.save(q); render();
      };
      const del = el('button', 'mini danger', '删除');
      del.onclick = () => {
        if (confirm('删除「' + p.title + '」？不可恢复。')) { Store.remove(p.id); if (cur && cur.id === p.id) cur = Store.current(); render(); }
      };
      a.appendChild(open); a.appendChild(ren); a.appendChild(dup); a.appendChild(del);
      it.appendChild(a);
      w.appendChild(it);
    });
    stage.appendChild(w);
    const bk = el('div', 'card');
    bk.appendChild(el('h3', '', '备份'));
    const b1 = el('button', 'mini', '导出全量备份');
    b1.onclick = exportBackup;
    const b2 = el('button', 'mini', '导入备份');
    b2.onclick = importBackup;
    bk.appendChild(b1); bk.appendChild(b2);
    bk.appendChild(el('div', 'hint', '备份包含：所有作品（含正文/大纲/设定/人工修改历史）、自定义方向库、提示词修改、接口设置（不含 API Key）。数据只存在这台设备上，换设备或清缓存前记得导出。'));
    stage.appendChild(bk);
  }

  /* 全量备份：项目 + 方向库 + 配置 + 所有提示词修改 */
  function exportBackup() {
    const cfg = Store.cfg();
    const data = {
      v: 2,
      app: '番茄短篇工坊',
      at: Date.now(),
      counts: {},
      projects: Store.projects(),
      trends: TRENDS.getCustom(),
      trendsHidden: TRENDS.getHidden(),
      prompts: cfg.prompts || {},
      settings: {
        baseUrl: cfg.baseUrl, model: cfg.model, temperature: cfg.temperature,
        cards: cfg.cards, maxTokens: cfg.maxTokens, stream: cfg.stream, noThinking: cfg.noThinking
      }
    };
    data.counts.projects = data.projects.length;
    data.counts.trends = data.trends.length;
    data.counts.prompts = Object.keys(data.prompts).length;
    // 不导出 API Key（安全）
    const name = '短篇工坊全量备份-' + new Date().toISOString().slice(0, 10) + '.json';
    download(name, JSON.stringify(data, null, 2), 'application/json');
    toast('已导出：' + data.counts.projects + ' 个项目、' + data.counts.trends + ' 个自定义方向');
  }
  function importBackup() {
    // iOS 上必须把 input 挂进文档，否则 .click() 静默失效
    const inp = el('input');
    inp.type = 'file';
    inp.accept = '.json,application/json,.txt';
    inp.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0';
    document.body.appendChild(inp);
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) { inp.remove(); return; }
      const r = new FileReader();
      r.onload = () => {
        try { applyBackup(String(r.result)); }
        catch (e) { toast('导入失败：' + e.message); }
        inp.remove();
      };
      r.onerror = () => { toast('读取文件失败，换一个文件试试'); inp.remove(); };
      r.readAsText(f, 'utf-8');
    };
    inp.click();
    setTimeout(() => { if (inp.parentNode) inp.remove(); }, 120000);
  }

  /* 解析并合并备份：新增项目、跳过重名的、可选覆盖 */
  function applyBackup(text) {
    let d;
    try { d = JSON.parse(text); } catch (e) { throw new Error('不是有效的 JSON 文件'); }
    const arr = Array.isArray(d) ? d : (d.projects || []);
    if (!Array.isArray(arr) || !arr.length) throw new Error('文件里没有项目数据');
    const good = arr.filter(p => p && p.id && p.steps);
    if (!good.length) throw new Error('数据格式不认识（可能不是本 App 的备份）');
    // 恢复方向库与提示词（有就恢复）
    if (Array.isArray(d.trends) && d.trends.length) {
      const cur2 = TRENDS.getCustom();
      const ids = new Set(cur2.map(x => x.id));
      d.trends.forEach(t => { if (!ids.has(t.id)) { cur2.push(t); ids.add(t.id); } });
      localStorage.setItem('ts_trends_v1', JSON.stringify(cur2));
    }
    if (Array.isArray(d.trendsHidden)) localStorage.setItem('ts_trends_hidden', JSON.stringify(d.trendsHidden));
    if (d.prompts && typeof d.prompts === 'object') {
      Store.setCfg({ prompts: Object.assign({}, Store.cfg().prompts || {}, d.prompts) });
    }
    const existing = Store.projects();
    const byId = new Map(existing.map(p => [p.id, p]));
    let added = 0, replaced = 0, dup = 0;
    good.forEach(p => {
      const e = byId.get(p.id);
      if (!e) { Store.save(p); added++; }
      else if ((p.updatedAt || 0) > (e.updatedAt || 0)) { Store.save(p); replaced++; }
      else dup++;
    });
    if (!added && !replaced) {
      toast('没有新内容：备份里的 ' + dup + ' 个项目本地都有，且不比本地新');
      return;
    }
    toast('导入完成：新增 ' + added + ' 个' + (replaced ? '，更新 ' + replaced + ' 个' : '') + (dup ? '，跳过 ' + dup + ' 个重复' : ''));
    render();
  }


  function download(name, text, mime) {
    const blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
    const a = el('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  /* ===== 导出 ===== */
  /* 番茄格式：不隔行——段落之间只留一个换行，去掉所有空行 */
  function toTomato(text) {
    return String(text)
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map(l => l.replace(/[ \t\u3000]+$/g, ''))          // 去行尾空白
      .filter(l => l.trim() !== '')                        // 删掉空行
      .join('\n')
      .trim();
  }

  function openExport() {
    if (!cur) return;
    flushEdits();
    const man = cur.steps.manual && cur.steps.manual.editor;
    const full = (man && man.trim()) ? man
      : (cur.steps.polish.status === 'done' || cur.steps.polish.status === 'ready'
        ? Engine.cur(cur, 'polish') : Engine.joinDraft(cur));

    // 带节标题的版本（留档用）
    const mdPlain = full.replace(/\n{3,}/g, '\n\n').trim();
    // 番茄格式：直接粘后台，不隔行
    const tomato = toTomato(full);

    sheet(`
      <h2>导出 <button class="close">✕</button></h2>
      <div class="grid2">
        <div>
          <div class="field"><label>标题（可改）</label><input id="exTitle"></div>
          <div class="field"><label>简介（可改，150字内更好过审）</label><textarea id="exIntro" rows="3"></textarea></div>
        </div>
        <div>
          <div class="field"><label>正文字数</label><input id="exWords" readonly></div>
          <div class="field"><label>段落格式</label>
            <select id="exMode">
              <option value="tomato">不隔行（番茄后台直接用）</option>
              <option value="blank">段间空一行（留档/阅读用）</option>
            </select>
          </div>
        </div>
      </div>
      <div class="ex-preview" id="exPrev"></div>
      <div class="sheet-acts">
        <button class="primary-btn" id="exCopy">复制全文</button>
        <button class="ghost-btn" id="exTxt">下载 .txt</button>
        <button class="ghost-btn" id="exMd">下载 .md（含标题）</button>
      </div>
    `, (body) => {
      const T = $('#exTitle', body), I = $('#exIntro', body);
      const M = $('#exMode', body), P = $('#exPrev', body);
      T.value = cur.title;
      I.value = cur.brief.idea || '';
      $('#exWords', body).value = Engine.countWords(full) + ' 字';

      const build = () => (M.value === 'tomato' ? tomato : mdPlain);
      const mdFile = () => '# ' + (T.value || cur.title) + '\n\n' +
        (I.value ? '> ' + I.value.replace(/\n/g, '\n> ') + '\n\n' : '') + mdPlain;

      const drawPrev = () => {
        const t = build();
        P.textContent = t.slice(0, 400) + (t.length > 400 ? '\n…' : '');
      };
      M.onchange = drawPrev;
      drawPrev();

      $('#exCopy', body).onclick = () => { copy(build()); closeSheet(); };
      $('#exTxt', body).onclick = () => { download((T.value || '短篇') + '.txt', build()); toast('已下载'); };
      $('#exMd', body).onclick = () => { download((T.value || '短篇') + '.md', mdFile()); toast('已下载'); };
    });
  }


  /* ===== 设置 ===== */
  let settingsBack = null;
  function openSettings() { flushEdits(); settingsBack = (view === 'trends') ? 'trends' : null; if (view !== 'settings') navFrom.view = view; view = 'settings'; render(); }

  function renderSettings() {
    stage.innerHTML = '';
    const cfg = Store.cfg();
    // 顶部快捷提示：更新检查入口在页面最底部
    const tip = el('div', 'upd-tip');
    tip.appendChild(el('span', '', '看到旧版本？'));
    const jb = el('button', 'mini', '↓ 去底部检查更新');
    jb.onclick = () => {
      const cc = document.querySelector('.cache-ver');
      if (cc) cc.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    tip.appendChild(jb);
    stage.appendChild(tip);
    const c = el('div', 'card');
    c.appendChild(el('h3', '', 'AI 接口（OpenAI 兼容）'));
    const mk = (key, label, ph, area, type) => {
      const f = el('div', 'field');
      f.appendChild(el('label', '', label));
      const i = area ? el('textarea') : el('input');
      if (area) i.rows = 2; else i.type = type || 'text';
      i.placeholder = ph; i.value = cfg[key] || '';
      i.oninput = () => { Store.setCfg({ [key]: i.value }); };
      f.appendChild(i); c.appendChild(f); return i;
    };
    mk('baseUrl', 'Base URL', 'https://api.deepseek.com/v1');
    mk('apiKey', 'API Key', 'sk-...', false, 'password');
    const g = el('div', 'grid3');
    c.append(g);
    const mkIn = (key, label, type, ph) => {
      const f = el('div', 'field');
      f.appendChild(el('label', '', label));
      const i = el('input'); i.type = type; i.placeholder = ph || ''; i.value = cfg[key] ?? '';
      i.oninput = () => { Store.setCfg({ [key]: type === 'number' ? Number(i.value) : i.value }); };
      f.appendChild(i); g.appendChild(f);
    };
    mkIn('model', '模型名', 'text', 'deepseek-chat');
    mkIn('temperature', '温度', 'number', '0.9');
    mkIn('cards', '每次生成张数(1-4)', 'number', '1');
    mkIn('maxTokens', '单次输出上限(max_tokens)', 'number', '32000');
    const sw = el('label', 'switch-row');
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!cfg.stream;
    cb.onchange = () => Store.setCfg({ stream: cb.checked });
    sw.appendChild(cb); sw.appendChild(el('span', '', '流式输出（边写边显示）'));
    c.appendChild(sw);

    const sw2 = el('label', 'switch-row');
    const cb2 = el('input'); cb2.type = 'checkbox'; cb2.checked = cfg.noThinking !== false;
    cb2.onchange = () => Store.setCfg({ noThinking: cb2.checked });
    sw2.appendChild(cb2);
    sw2.appendChild(el('span', '', '关闭深度思考（仅对豆包 seed 系列自动生效，其他模型不传该参数）'));
    c.appendChild(sw2);
    const row = el('div', 'sheet-acts');
    const test = el('button', 'ghost-btn', '测试连接');
    const out = el('div', 'err'); out.hidden = true;
    test.onclick = async () => {
      out.hidden = false; out.textContent = '正在测试…';
      try { const r = await API.testConn(); out.textContent = '✓ 连接正常：' + r.slice(0, 30); out.className = 'ok-box'; }
      catch (e) { out.textContent = '✕ ' + e.message; out.className = 'err'; }
    };
    row.appendChild(test);
    const backTarget = cur && navFrom.view === 'project' ? 'project' : (settingsBack || (cur ? 'project' : 'home'));
    const back = el('button', 'primary-btn', '← 返回' + (backTarget === 'project' && cur ? '「' + (cur.title || '短篇') + '」' : '首页'));
    back.onclick = () => {
      const t = settingsBack || navFrom.view || (cur ? 'project' : 'home');
      settingsBack = null; navFrom.view = null;
      view = t; render();
    };
    row.appendChild(back);
    c.appendChild(row);
    c.appendChild(out);
    stage.appendChild(c);

    // 提示词
    const pc = el('div', 'card');
    pc.appendChild(el('h3', '', '提示词'));
    pc.appendChild(el('div', 'hint', '每个工序的提示词都可以改。{{topic}} 这类占位符会被自动替换成上一步的成果。'));
    const P = PROMPTS.get();
    const keys = ['system', 'topic', 'setting', 'outline', 'draft', 'polish', 'trendFit', 'fitSetting', 'fitOutline', 'fitDraft', 'fitPolish', 'polishChunk', 'lead', 'leadFit', 'storyCheck', 'trendExtract', 'trendSuggest'];
    const names = { system: '系统提示（全局）', topic: '① 选题', setting: '② 设定人设', outline: '③ 分节大纲', draft: '④ 逐节正文', polish: '⑤ 润色成稿',
      trendFit: '诊断 · 选题方向', fitSetting: '诊断 · 设定', fitOutline: '诊断 · 大纲', fitDraft: '诊断 · 正文', fitPolish: '诊断 · 定稿',
      polishChunk: '⑤ 润色 · 单段', lead: '④ 导语 · 生成', leadFit: '④ 导语 · 诊断', storyCheck: '④ 整篇逻辑检查', trendExtract: '热门方向 · 拆解文章', trendSuggest: '热门方向 · 组合创意' };
    keys.forEach(k => {
      const acc = el('div', 'acc');
      const hd = el('button', 'acc-hd');
      hd.appendChild(el('span', '', names[k]));
      hd.appendChild(el('span', '', '▾'));
      const ta = el('textarea'); ta.rows = 12; ta.value = P[k];
      ta.style.display = 'none';
      hd.onclick = () => { const open = ta.style.display !== 'none'; ta.style.display = open ? 'none' : 'block'; };
      ta.oninput = () => {
        const pr = Store.cfg().prompts || {}; pr[k] = ta.value; Store.setCfg({ prompts: pr });
      };
      const rb = el('button', 'mini', '恢复默认');
      rb.onclick = () => {
        if (!confirm('恢复默认提示词？')) return;
        const pr = Store.cfg().prompts || {}; delete pr[k]; Store.setCfg({ prompts: pr });
        ta.value = PROMPTS.DEFAULTS[k]; toast('已恢复');
      };
      acc.appendChild(hd); acc.appendChild(ta); acc.appendChild(rb);
      pc.appendChild(acc);
    });
    stage.appendChild(pc);

    // 缓存与更新
    const cc = el('div', 'card');
    cc.appendChild(el('h3', '', '缓存与更新'));
    cc.appendChild(el('div', 'hint', 'App 会缓存文件以便离线打开，但有时会导致「改了看不到新版」。点下面的按钮可以强制拉最新版本，不用删图标重装。'));
    const cur_ver = (document.querySelector('script[src*="app.js"]') || {}).src || '';
    const mv = cur_ver.match(/v=(\d+)/);
    cc.appendChild(el('div', 'cache-ver', '当前版本：v' + (mv ? mv[1] : '?')));

    const rows = el('div', 'doc-ops');
    const b1 = el('button', 'primary-btn', '↻ 检查并更新到最新');
    b1.onclick = async () => {
      b1.disabled = true;
      b1.textContent = '正在更新…';
      try {
        const n = await clearAppCache(true);
        toast(n ? '已清除 ' + n + ' 个缓存，正在重新加载' : '缓存已是最新，重新加载');
        setTimeout(() => location.reload(), 500);
      } catch (e) {
        b1.disabled = false;
        b1.textContent = '↻ 检查并更新到最新';
        toast('更新失败：' + e.message);
      }
    };
    const b2 = el('button', 'ghost-btn', '仅强制刷新页面');
    b2.onclick = () => { location.reload(); };
    rows.appendChild(b1); rows.appendChild(b2);
    cc.appendChild(rows);
    cc.appendChild(el('div', 'hint', '提示：如果更新后仍看到旧内容，核对上面「当前版本」有没有变大。'));
    stage.appendChild(cc);

    stage.appendChild(el('div', 'pad'));
  }

  /* 清除 Service Worker 缓存；返回清掉的条数 */
  async function clearAppCache(reload) {
    let count = 0;
    // 通知 SW 自己也清一遍
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage('clear-cache');
      }
    } catch (e) {}
    if ('caches' in window) {
      const keys = await caches.keys();
      for (const k of keys) {
        if (await caches.delete(k)) count++;
      }
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const r of regs) {
        try { await r.unregister(); count++; } catch (e) {}
      }
    }
    return count;
  }
  /* ===== 事件绑定 ===== */
  $('#btnHome').onclick = () => {
    if (busy) { toast('正在生成，先停一下'); return; }
    if (view === 'home') { view = cur ? 'project' : 'home'; } else { flushEdits(); view = 'home'; }
    render();
  };
  $('#btnSet').onclick = openSettings;
  $('#btnDraft').onclick = openDraft;
  $('#btnExport').onclick = openExport;
  els.bGen.onclick = () => {
    if (!cur || busy) return;
    if (cur.step === 'draft') return doDraftPart(cur.steps.draft.partIdx || 0, { mode: 'fresh' });
    if (cur.step === 'polish') return doPolishChunks({ mode: 'fresh' });
    doGen(cur.step);
  };
  els.bRegen.onclick = doRegen;
  els.bRevise.onclick = doRevise;
  els.bApprove.onclick = doApprove;
  els.bStop.onclick = () => {
    if (busy) { busy.ctrl.abort(); toast('已停止'); }
  };

  /* 启动 */

  render();
})();