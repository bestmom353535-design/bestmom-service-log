(() => {
  if (window.__BESTMOM_ADMIN_SIGNATURE_EDIT_V75__) return;
  window.__BESTMOM_ADMIN_SIGNATURE_EDIT_V75__ = true;

  const previousOpenDay = window.openDay;
  if (typeof previousOpenDay !== 'function') return;

  function isAdmin() {
    return typeof me !== 'undefined' && me?.role === 'admin';
  }

  function getDayCard() {
    return document.querySelector('#day > .card');
  }

  function getSignatureHeading(card) {
    return [...(card?.querySelectorAll('h3') || [])]
      .find((h) => h.textContent?.includes('산모 확인서명')) || null;
  }

  async function loadImage(src) {
    if (!src) return null;
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('서명을 불러오지 못했습니다.'));
      img.src = src;
    });
    return img;
  }

  function setupCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#111827';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    let drawing = false;
    let dirty = false;
    let hasContent = false;

    const point = (event) => {
      const r = canvas.getBoundingClientRect();
      return { x: event.clientX - r.left, y: event.clientY - r.top };
    };

    canvas.onpointerdown = (event) => {
      drawing = true;
      canvas.setPointerCapture?.(event.pointerId);
      const p = point(event);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      dirty = true;
      hasContent = true;
    };

    canvas.onpointermove = (event) => {
      if (!drawing) return;
      const p = point(event);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      dirty = true;
    };

    canvas.onpointerup = () => { drawing = false; };
    canvas.onpointercancel = () => { drawing = false; };

    return {
      ctx,
      rectWidth: rect.width,
      rectHeight: rect.height,
      markDirty() { dirty = true; hasContent = true; },
      setHasContent(value) { hasContent = Boolean(value); },
      isDirty() { return dirty; },
      hasContent() { return hasContent; },
      clear() {
        ctx.clearRect(0, 0, rect.width, rect.height);
        dirty = true;
        hasContent = false;
      }
    };
  }

  async function drawSignature(canvasState, image) {
    if (!image) return;
    const { ctx, rectWidth: width, rectHeight: height } = canvasState;
    ctx.clearRect(0, 0, width, height);

    const pad = 10;
    const maxW = Math.max(1, width - pad * 2);
    const maxH = Math.max(1, height - pad * 2);
    const ratio = Math.min(maxW / image.width, maxH / image.height);
    const drawW = image.width * ratio;
    const drawH = image.height * ratio;
    ctx.drawImage(image, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
    canvasState.setHasContent(true);
  }

  async function loadSignatureChoices(caseId, day, select, button) {
    button.disabled = true;
    try {
      const { data, error } = await sb.from('daily_records')
        .select('id,service_day,service_date,signature_data,signed_at')
        .eq('case_id', caseId)
        .neq('service_day', Number(day))
        .not('signature_data', 'is', null)
        .order('service_day', { ascending: true });
      if (error) throw error;
      const rows = (data || []).filter(r => Boolean(r.signature_data));
      select.replaceChildren(new Option(rows.length ? '서명 날짜 선택' : '저장된 다른 서명 없음', ''));
      for (const r of rows) select.add(new Option(`${r.service_date || '날짜 없음'} · ${r.service_day}일차`, String(r.id)));
      select.disabled = !rows.length;
      select.onchange = () => { button.disabled = !select.value; };
      return rows;
    } catch (error) {
      select.replaceChildren(new Option('서명 목록 조회 실패', ''));
      select.disabled = true;
      console.warn('signature choices load error', error);
      return [];
    }
  }

  function removeEditor() {
    document.querySelector('[data-admin-signature-editor]')?.remove();
  }

  async function openEditor(day, section) {
    removeEditor();

    const record = (typeof currentRecord !== 'undefined' && currentRecord?.id)
      ? currentRecord
      : null;
    if (!record) {
      alertMsg('먼저 해당 일차의 제공기록을 저장해주세요.');
      return;
    }

    const editor = document.createElement('div');
    editor.dataset.adminSignatureEditor = '1';
    editor.style.cssText = 'margin-top:12px;padding:12px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc;';
    editor.innerHTML = `
      <div style="font-size:13px;font-weight:800;margin-bottom:8px">운영자 서명 수정</div>
      <canvas id="adminSignatureCanvas" class="sigbox" style="height:230px;border:2px solid #64748b"></canvas>
      <div class="row mt">
        <button type="button" id="adminSignatureClear" class="secondary">지우기</button>
        <select id="adminSignatureSource" aria-label="서명 날짜 선택" disabled style="flex:1;min-width:150px"><option value="">서명 날짜 불러오는 중</option></select>
        <button type="button" id="adminSignatureCopy" class="secondary" disabled>서명 불러오기</button>
      </div>
      <div class="row mt" style="justify-content:flex-end">
        <button type="button" id="adminSignatureCancel" class="secondary">취소</button>
        <button type="button" id="adminSignatureSave" class="primary">서명 수정 저장</button>
      </div>
      <div class="muted tiny" style="margin-top:7px">서명만 수정되며 해당 일차의 제공기록 내용은 변경하지 않습니다.</div>
    `;
    section.appendChild(editor);

    const canvas = document.getElementById('adminSignatureCanvas');
    const state = setupCanvas(canvas);
    let copiedFromDay = null;
    let copiedSource = null;
    const sourceSelect = editor.querySelector('#adminSignatureSource');
    const sourceButton = editor.querySelector('#adminSignatureCopy');
    const sourceNote = document.createElement('div');
    sourceNote.className = 'muted tiny';
    sourceNote.style.marginTop = '6px';
    sourceNote.textContent = '같은 산모님의 다른 날짜 서명만 선택할 수 있습니다. 해당 일차 기록을 산모님이 확인하고 서명 재사용에 동의한 경우에만 저장해주세요.';
    sourceSelect.parentElement.after(sourceNote);
    const caseIdForSignature = currentCase.id;
    const sourceRowsPromise = loadSignatureChoices(caseIdForSignature, day, sourceSelect, sourceButton);

    if (record.signature_data) {
      try {
        const image = await loadImage(record.signature_data);
        await drawSignature(state, image);
      } catch (error) {
        console.warn('existing signature load error', error);
      }
    }

    document.getElementById('adminSignatureClear').onclick = () => {
      state.clear();
      copiedFromDay = null;
      copiedSource = null;
      canvas.style.pointerEvents = '';
      sourceNote.textContent = '산모님이 해당 일차 기록을 확인하고 동의한 경우에만 서명을 저장해주세요.';
    };

    sourceButton.onclick = async () => {
      sourceButton.disabled = true;
      sourceSelect.disabled = true;
      try {
        const rows = await sourceRowsPromise;
        const source = rows.find(r => String(r.id) === sourceSelect.value);
        if (!source?.signature_data) return alertMsg('불러올 서명 날짜를 선택해주세요.');
        const image = await loadImage(source.signature_data);
        await drawSignature(state, image);
        state.markDirty();
        copiedFromDay = Number(source.service_day);
        copiedSource = source;
        canvas.style.pointerEvents = 'none';
        sourceNote.textContent = `선택한 원본: ${source.service_date || '날짜 없음'} · ${source.service_day}일차 (직접 입력하려면 지우기를 눌러주세요.)`;
      } catch (error) {
        console.error(error);
        alertMsg(`서명을 불러오지 못했습니다. ${error?.message || ''}`);
      } finally {
        sourceSelect.disabled = false;
        sourceButton.disabled = !sourceSelect.value;
      }
    };

    document.getElementById('adminSignatureCancel').onclick = removeEditor;

    document.getElementById('adminSignatureSave').onclick = async () => {
      if (!state.hasContent()) {
        return alertMsg('서명을 작성하거나 날짜를 선택해 서명을 불러와주세요.');
      }
      if (!state.isDirty() && record.signature_data) {
        return alertMsg('수정된 서명이 없습니다.');
      }

      const targetLabel = `${record.service_date || '해당 날짜'} · ${day}일차`;
      const ok = window.confirm(copiedSource
        ? `${targetLabel} 기록을 산모님이 확인하셨으며, ${copiedSource.service_date || '원본 날짜'} · ${copiedSource.service_day}일차 서명을 이 기록에 재사용하는 데 명시적으로 동의하셨습니까?\n\n실제 보완 처리 시각과 원본 서명 정보가 기록됩니다. 동의하지 않으셨다면 취소해주세요.`
        : `${targetLabel} 산모 서명을 저장하시겠습니까? 산모님이 직접 입력한 서명만 저장해주세요.`);

      if (!ok) return;

      const button = document.getElementById('adminSignatureSave');
      button.disabled = true;
      try {
        const signatureData = copiedSource ? copiedSource.signature_data : canvas.toDataURL('image/png');
        const previousSignedAt = record.signed_at || null;
        const hadPreviousSignature = Boolean(record.signature_data);
        const now = new Date().toISOString();
        if (copiedSource) {
          const { error: consentError } = await sb.from('record_audit').insert({
            record_id: record.id,
            case_id: caseIdForSignature,
            actor_id: me?.id || null,
            action: 'admin_signature_copy_authorized',
            details: {
              service_day: Number(day),
              target_service_date: record.service_date || null,
              copied_from_service_day: copiedFromDay,
              copied_from_service_date: copiedSource.service_date || null,
              copied_from_record_id: copiedSource.id,
              source_signed_at: copiedSource.signed_at || null,
              consent_confirmed: true,
              confirmed_at: now
            }
          });
          if (consentError) throw new Error('서명 사용 동의 이력을 기록하지 못해 저장을 중단했습니다.');
        }

        const { data: updated, error } = await sb
          .from('daily_records')
          .update({
            signature_data: signatureData,
            signed_at: now,
            signed_user_agent: navigator.userAgent,
            locked: true
          })
          .eq('id', record.id)
          .select()
          .single();
        if (error) throw error;

        try {
          await sb.from('record_audit').insert({
            record_id: record.id,
            case_id: currentCase.id,
            actor_id: me?.id || null,
            action: 'admin_signature_corrected',
            details: {
              service_day: Number(day),
              had_previous_signature: hadPreviousSignature,
              previous_signed_at: previousSignedAt,
              copied_from_service_day: copiedFromDay,
              copied_from_service_date: copiedSource?.service_date || null,
              copied_from_record_id: copiedSource?.id || null,
              source_signed_at: copiedSource?.signed_at || null,
              target_service_date: record.service_date || null,
              consent_confirmed: copiedSource ? true : null,
              corrected_at: now
            }
          });
        } catch (auditError) {
          console.warn('signature correction audit error', auditError);
        }

        currentRecord = updated;
        alertMsg('산모 서명을 수정했습니다.');
        if (typeof window.refreshRecordStatus === 'function') {
          await window.refreshRecordStatus(currentCase?.id);
        }
        await window.openDay(day, true);
      } catch (error) {
        console.error(error);
        alertMsg(`서명을 수정하지 못했습니다. ${error?.message || ''}`);
        button.disabled = false;
      }
    };
  }

  function ensureSection(day, adminMode) {
    if (!adminMode || !isAdmin()) return;

    const card = getDayCard();
    if (!card) return;

    let heading = getSignatureHeading(card);
    let section = heading?.parentElement || null;

    if (!heading) {
      section = document.createElement('div');
      section.dataset.adminSignatureSection = '1';
      section.innerHTML = `
        <div class="hr"></div>
        <div class="row space" style="align-items:center">
          <h3 style="margin:0">산모 확인서명</h3>
          <span style="display:inline-block;padding:3px 7px;border-radius:999px;background:#f3f4f6;color:#6b7280;font-size:11px;font-weight:800">서명 없음</span>
        </div>
        <div style="margin-top:10px;width:100%;height:140px;border:2px solid #9ca3af;border-radius:12px;background:#fff;display:flex;align-items:center;justify-content:center;color:#9ca3af;font-size:13px;font-weight:700">
          저장된 산모 서명이 없습니다.
        </div>
      `;
      card.appendChild(section);
      heading = getSignatureHeading(section);
    } else {
      const existingEndedWrap = card.querySelector('[data-ended-signature-empty]');
      if (existingEndedWrap) section = existingEndedWrap;
      else {
        const img = heading.nextElementSibling;
        const wrap = document.createElement('div');
        wrap.dataset.adminSignatureSection = '1';
        heading.parentElement?.insertBefore(wrap, heading);
        wrap.appendChild(heading);
        if (img?.tagName === 'IMG') wrap.appendChild(img);
        section = wrap;
      }
    }

    if (!section || section.querySelector('[data-admin-signature-edit-button]')) return;

    const recordExists = typeof currentRecord !== 'undefined' && Boolean(currentRecord?.id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary mt';
    button.dataset.adminSignatureEditButton = '1';
    button.textContent = currentRecord?.signature_data ? '서명 수정' : '서명 입력';
    button.disabled = !recordExists;
    button.onclick = () => openEditor(Number(day), section);
    section.appendChild(button);

    if (!recordExists) {
      const hint = document.createElement('div');
      hint.className = 'muted tiny';
      hint.style.marginTop = '5px';
      hint.textContent = '해당 일차 기록을 먼저 저장하면 서명을 입력할 수 있습니다.';
      section.appendChild(hint);
    }
  }

  window.openDay = async function openDayWithAdminSignatureEdit(day, adminMode) {
    await previousOpenDay(day, adminMode);
    ensureSection(Number(day), Boolean(adminMode));
  };
})();