(() => {
  const nav = $('adminNav');
  const active = nav.querySelector('[data-tab="cases"]');
  const all = document.createElement('button');
  all.className = 'tab';
  all.dataset.tab = 'all';
  all.textContent = '전체 목록';
  active.before(all);
  active.textContent = '진행중';
  nav.querySelector('[data-tab="ended"]').textContent = '종료';
  const normalize = v => String(v || '').normalize('NFC').replace(/\s/g,'').toLowerCase();
  const previous = window.showAdminTab;
  let first = true;

  async function pages(makeQuery, receive) {
    for (let offset = 0; ; ) {
      const {data,error} = await makeQuery().range(offset,offset+499);
      if (error) throw error;
      if (!data.length || !receive(data)) return;
      offset += data.length;
      if (data.length < 500) return;
    }
  }

  async function showAll(query = '', limit = 60, scroll = 0) {
    if (me?.role !== 'admin') return;
    first = false;
    nav.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b === all));
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <style>
      #allRows article{display:flex;align-items:center;gap:10px;border-bottom:1px solid #e5e7eb;padding:13px 0}
      #allRows article>div{flex:1;min-width:0;overflow-wrap:anywhere}
      #allRows button{width:auto;white-space:nowrap;padding:8px 12px}
      #allRows span{display:inline-block;margin-left:8px;padding:3px 8px;border-radius:14px;font-size:12px;font-weight:700}
      #allRows .muted{margin-top:4px;font-size:13px}
      </style>
      <h3>전체 목록</h3>
      <input type="search" aria-label="산모 또는 관리사 이름 검색" placeholder="산모 또는 관리사 이름 검색" autocomplete="off">
      <div class="muted mt" role="status"></div>
      <div id="allRows"></div>
      <button class="secondary full mt" hidden>더 보기</button>`;
    main().replaceChildren(card);
    const input = card.querySelector('input'), rows = $('allRows');
    const info = card.querySelector('[role=status]'), more = card.querySelector('button');
    input.value = query;
    info.textContent = '목록을 불러오는 중…';
    const cases = new Map();
    let loading = true, warning = '';
    function draw() {
      const q = normalize(input.value);
      const found = [...cases.values()].filter(c => !q || normalize(c.mother_name).includes(q)
        || [...c.names].some(name => normalize(name).includes(q)));
      info.textContent = (found.length ? found.length+'건' : loading ? '' : q ? '검색 결과가 없습니다.' : '등록된 기록이 없습니다.')
        + (loading ? ' 조회 중…' : warning);
      more.hidden = found.length <= limit;
      rows.innerHTML = found.slice(0,limit).map((c,i) => {
        const [label,color,bg] = c.final_completed_at ? ['최종완성','#067258','#dcfce7']
          : c.status === 'active' ? ['진행중','#1d4ed8','#e5efff'] : ['종료','#475569','#eef1f5'];
        const branch = {bundang:'분당',yongin:'용인'}[c.branch];
        return `<article><div><b>${escapeHtml(c.mother_name)}</b><span style="color:${color};background:${bg}">${label}</span>
          <div class="muted">관리사 ${escapeHtml([...c.names].join(', ') || '미지정')}</div>
          <div class="muted">${escapeHtml([c.log_kind==='general'?'일반':'바우처',c.start_date,branch,c.service_days && c.service_days+'일'].filter(Boolean).join(' · '))}</div></div>
          <button class="secondary" data-index="${i}">기록 보기</button></article>`;
      }).join('');
      rows.onclick = async e => {
        const btn = e.target.closest('[data-index]');
        if (!btn || btn.disabled) return;
        const c = found[Number(btn.dataset.index)], y = window.scrollY;
        btn.disabled = true;
        try {
          if (c.final_completed_at) await window.openFinalCompletedRecord(c.id);
          else if (c.status !== 'active') await window.openEndedRecord(c.id);
          else await window.openCase(c.id,true);
          const back = $('back');
          if (back && all.classList.contains('active')) back.onclick = () => showAll(input.value,limit,y);
        } finally { btn.disabled = false; }
      };
    }
    input.oninput = () => { limit = 60; scroll = 0; draw(); };
    more.onclick = () => { limit += 60; draw(); };
    try {
      await pages(() => sb.from('service_cases')
        .select('id,log_kind,status,final_completed_at,mother_name,start_date,service_days,branch,caregiver_name_override,caregiver:profiles!service_cases_caregiver_id_fkey(full_name)')
        .in('status',['active','completed','stopped'])
        .order('start_date',{ascending:false,nullsFirst:false}).order('id'), data => {
          if (!card.isConnected) return false;
          for (const c of data) {
            c.names = new Set([c.caregiver?.full_name,c.caregiver_name_override].filter(Boolean));
            cases.set(c.id,c);
          }
          draw();
          return true;
        });
      if (!card.isConnected) return;
      const results = await Promise.allSettled([
        ['caregiver_change_history',['previous_name','next_name'],'id'],
        ['caregiver_day_assignments',['caregiver_name'],'service_day'],
        ['caregiver_missing_days',['caregiver_name'],'id']
      ].map(([table,fields,key]) => pages(() => sb.from(table).select(['case_id',...fields].join(','))
        .order('case_id').order(key), data => {
          if (!card.isConnected) return false;
          for (const row of data) for (const field of fields) {
            if (row[field]) cases.get(row.case_id)?.names.add(row[field]);
          }
          return true;
        })));
      if (results.some(r => r.status === 'rejected')) warning = ' · 일부 관리사 변경 내역을 불러오지 못했습니다.';
      if (!card.isConnected) return;
      loading = false;
      draw();
      if (scroll) window.scrollTo(0,scroll);
    } catch {
      info.textContent = '전체 목록을 불러오지 못했습니다. 전체 목록을 다시 눌러주세요.';
      input.disabled = true;
      more.hidden = true;
    }
  }
  // Ignore late responses from the legacy active list during session restore.
  new MutationObserver(() => {
    if (all.classList.contains('active') && !main().querySelector('#allRows') &&
        [...main().querySelectorAll(':scope > .card > h3')].some(h => h.textContent.startsWith('서비스 현황'))) showAll();
  }).observe(main(), {childList:true});
  window.showAdminTab = function(tab) {
    if (tab === 'cases' && all.classList.contains('active')) return;
    if (tab === 'all' || (tab === 'cases' && first)) return showAll();
    return previous(tab);
  };
  all.onclick = () => showAll();
  active.onclick = () => { first = false; return previous('cases'); };
  // The older menu can reselect cases shortly after automatic login.
  if (me?.role === 'admin' && active.classList.contains('active')) {
    setTimeout(() => {
      if (first && active.classList.contains('active')) showAll();
    }, 160);
  }
})();
