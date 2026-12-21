(() => {
  window.caregiverHome = async function caregiverHomeNewestFirst() {
    const { data: cases, error } = await sb
      .from('service_cases')
      .select('*')
      .eq('status', 'active')
      .order('created_at', { ascending: false });

    if (error) {
      console.error(error);
      main().innerHTML = '<div class="card"><p>배정된 서비스를 불러오지 못했습니다.</p></div>';
      return;
    }

    const active=new Map(cases.map(c=>[c.id,c]));
    const paired=new Map(cases.filter(c=>c.voucher_parent&&active.has(c.voucher_parent)).map(c=>[c.voucher_parent,c]));
    const display=cases.filter(c=>!paired.has(c.voucher_parent)).map(c=>{
      const extra=paired.get(c.id);
      if(!extra)return c;
      const started=extra.start_date<=todayKST();
      return {...(started?extra:c),alternate:started?c:extra};
    });
    main().innerHTML = `
      <div class="card">
        <h3>내 서비스</h3>
        ${(cases || []).length ? display.map((c) => `
          <div class="case row space">
            <div><b>${escapeHtml(c.mother_name)}</b><div class="muted">${c.log_kind==='general'?'바우처 미지원 산모 · '+escapeHtml(c.start_date):escapeHtml(c.baby_name || '')} · ${c.service_days}일</div></div>
            <button class="primary" onclick="openCase('${c.id}', false)">기록 입력</button>
            ${c.alternate?`<button class="secondary" style="font-size:13px" onclick="openCase('${c.alternate.id}',false)">${c.log_kind==='general'?'이전 바우처 기록':'일반 연장 · '+escapeHtml(c.alternate.start_date)}</button>`:''}
          </div>`).join('') : '<p class="muted">배정된 서비스가 없습니다.</p>'}
      </div>`;
  };
})();