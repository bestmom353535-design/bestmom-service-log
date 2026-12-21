(() => {
  const previousOpenCase = window.openCase;
  const previousOpenDay = window.openDay;
  if (typeof previousOpenCase !== 'function' || typeof previousOpenDay !== 'function') return;

  const completeButtonHtml = (caseId) => `
    <button class="primary full mt" data-complete-case="${caseId}" style="margin-top:16px">
      최종 전송 · 서비스 완료
    </button>
    <div class="notice" style="margin-top:8px;text-align:center;font-weight:800">
      ⚠️ 서비스 마지막 제공일자에만 눌러주세요.<br>
      최종 제출 후에는 추가 기록을 입력할 수 없습니다.
    </div>`;

  const incompleteNoticeHtml = () => `
    <div class="notice" data-final-submit-wait style="margin-top:16px;text-align:center">
      <b>마지막 제공일자입니다.</b><br>
      전체 기록을 모두 저장한 뒤 최종 제출할 수 있습니다.<br>
      미작성 기록이 남아 있는 경우 사무실에 확인해주세요.
    </div>`;

  async function finishService(caseId, button) {
    const ok = window.confirm(
      '오늘이 이 서비스의 마지막 제공일자이 맞습니까?\n\n모든 일차 기록과 산모 서명을 확인한 뒤 최종 전송해주세요.\n최종 전송 후 사무실에 완료 상태가 표시되며 내 서비스 목록에서는 사라집니다.'
    );
    if (!ok) return;

    if (button) button.disabled = true;
    try {
      const { error } = await sb.rpc('complete_service_case', { p_case_id: caseId });
      if (error) {
        alertMsg(error.message || '기록지를 최종 제출하지 못했습니다.');
        return;
      }

      alertMsg('사무실에 최종 전송되었습니다. 완료된 산모님은 내 서비스 목록에서 제외됩니다.');
      await window.caregiverHome();
      setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 50);
    } finally {
      if (button && document.body.contains(button)) button.disabled = false;
    }
  }

  function bindCompleteButton(root, caseId) {
    const button = root?.querySelector?.(`[data-complete-case="${caseId}"]`);
    if (!button || button.dataset.bound === '1') return;
    button.dataset.bound = '1';
    button.onclick = () => finishService(caseId, button);
  }

  window.caregiverHome = async function caregiverHomeActiveOnly() {
    // 최종 전송 및 중도 종료된 서비스는 관리사 화면에서 숨기며 원본 데이터는 보존한다.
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
            <div>
              <b>${escapeHtml(c.mother_name)}</b>
              <div class="muted">${c.log_kind==='general'?'바우처 미지원 산모 · '+escapeHtml(c.start_date)+' · ':Number(c.baby_count)===2 ? '쌍생아 · ' : escapeHtml(c.baby_name || '')+' · '}${c.service_days}일</div>
              ${Number(c.baby_count)===2 ? `
                <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:7px;font-size:12px;font-weight:900;">
                  <span style="border:1px solid #93c5fd;background:#dbeafe;color:#1d4ed8;padding:5px 8px;border-radius:7px;">신생아 1 · ${escapeHtml(c.baby_name || '첫째 아기')}</span>
                  <span style="border:1px solid #fdba74;background:#ffedd5;color:#c2410c;padding:5px 8px;border-radius:7px;">신생아 2 · ${escapeHtml(c.baby2_name || '둘째 아기')}</span>
                </div>` : ''}
            </div>
            <button class="primary" onclick="openCase('${c.id}', false)">기록 입력</button>
            ${c.alternate?`<button class="secondary" style="font-size:13px" onclick="openCase('${c.alternate.id}',false)">${c.log_kind==='general'?'이전 바우처 기록':'일반 연장 · '+escapeHtml(c.alternate.start_date)}</button>`:''}
          </div>`).join('') : '<p class="muted">진행 중인 서비스가 없습니다.</p>'}
      </div>`;
  };

  // 목록/일차 선택 화면에는 최종 제출 버튼을 보여주지 않는다.
  window.openCase = async function openCaseWithoutEarlySubmit(id, adminMode) {
    await previousOpenCase(id, adminMode);
  };

  window.openDay = async function openDayWithFinalSubmit(day, adminMode) {
    await previousOpenDay(day, adminMode);
    if (adminMode || !currentCase) return;

    const serviceDays = Number(currentCase.service_days || 0);
    if (Number(day) !== serviceDays) return;

    const caseId = currentCase.id;
    const { data: serviceCase, error: caseError } = await sb
      .from('service_cases')
      .select('status')
      .eq('id', caseId)
      .single();
    if (caseError || !serviceCase || serviceCase.status !== 'active') return;

    const dayCard = document.querySelector('#day > .card');
    if (!dayCard) return;

    dayCard.querySelector(`[data-complete-case="${caseId}"]`)?.remove();
    dayCard.querySelector('[data-final-submit-wait]')?.remove();

    let access;
    try { access=await caregiverRecordAccess(caseId); }
    catch(error) { console.warn('최종 전송 가능 여부 확인 실패',error); return; }
    if (!access.can_complete) {
      dayCard.insertAdjacentHTML('beforeend', incompleteNoticeHtml());
      return;
    }

    dayCard.insertAdjacentHTML('beforeend', completeButtonHtml(caseId));
    bindCompleteButton(dayCard, caseId);
  };
})();
