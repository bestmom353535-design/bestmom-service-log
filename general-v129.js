(() => {
  const esc=escapeHtml, oldOpen=window.openCase;
  const query=async p=>{const {data,error}=await p;if(error)throw error;return data};
  const summary=r=>[r.attendance,r.adults&&'성인 '+r.adults+'명',r.child!=='없음'&&'큰아이 '+r.child,r.minutes&&'연장 '+r.minutes+'분'].filter(Boolean).join(' · ');
  const stamp=s=>new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
  window.shiftStats=async cases=>{
    const counts=Object.fromEntries(cases.filter(c=>c.log_kind==='general').map(c=>[c.id,0]));
    const ids=Object.keys(counts);
    for(let i=0;i<ids.length;i+=30){
      const group=ids.slice(i,i+30);
      const {data,error}=await sb.from('general_shifts').select('case_id').in('case_id',group).neq('attendance','미근무');
      if(error)group.forEach(id=>counts[id]='조회 실패');
      else data.forEach(r=>counts[r.case_id]++);
    }
    return counts;
  };
  let generation=0;
  window.openCase=async(id,admin,printNow=false)=>{
    const token=++generation, viewer=me?.id;
    try{
      const c=await query(sb.from('service_cases').select('*').eq('id',id).single());
      if(token!==generation||viewer!==me?.id)return;
      if(c.log_kind!=='general'){
        await oldOpen(id,admin);
        if(admin&&me?.role==='admin'&&c.caregiver_id&&$('back')&&currentCase?.id===id){
          const ext=document.createElement('details');
          ext.innerHTML=`<summary style="cursor:pointer;padding:12px 0">일반 연장 등록</summary>
          <form><p class="muted">현재 담당 관리사에게 연장 시작일부터 별도의 일반 근무기록지를 배정합니다.</p>
          <label>연장 시작일<input type="date" name="start" required></label>
          <label>근무일수<select name="days">${[5,10,15,20].filter(n=>n>5||c.baby_count!==2).map(n=>'<option>'+n+'</option>').join('')}</select></label>
          <label>출산순위<select name="first" required><option value="">선택</option><option value="yes">초산</option><option value="no">경산</option></select></label>
          <button class="primary">일반 연장 등록</button></form>`;
          $('back').closest('.card')?.append(ext);
          ext.querySelector('form').onsubmit=async e=>{
            e.preventDefault();
            const {start,days,first}=Object.fromEntries(new FormData(e.target));
            if(!confirm(c.mother_name+' 산모님 · '+start+'부터 '+days+'일간 일반 연장으로 등록할까요?'))return;
            const btn=ext.querySelector('button');btn.disabled=true;
            try{const ID=await query(sb.rpc('extend_general_v129',{p_case:id,p_start:start,p_days:+days,p_first:first==='yes'}));await window.openCase(ID,true)}
            catch(err){btn.disabled=false;alertMsg(err.message)}
          };
        }
        return;
      }
      admin=me.role==='admin';
      const [rows,receipt,history]=await Promise.all([
        query(sb.from('general_shifts').select('*').eq('case_id',id).order('work_date')),
        query(sb.from('general_receipts').select('*').eq('case_id',id).maybeSingle()),
        admin?query(sb.from('general_history').select('*').eq('case_id',id).order('revision')):[]
      ]);
      if(token!==generation||viewer!==me?.id)return;
      currentCase=null;currentRecord=null;
      const today=todayKST(), worked=rows.filter(r=>r.attendance!=='미근무'), count=worked.length;
      const sum=field=>worked.reduce((n,r)=>n+r[field],0);
      const first=[c.start_date,c.caregiver_change_effective_date].filter(Boolean).sort().pop()||'';
      const editable=c.status==='active'&&!receipt&&!c.final_completed_at;
      const incident=rows.filter(r=>r.incident).length;
      main().innerHTML=`
      <section class="gl">
        <style>
        .gl [hidden]{display:none!important}.gl h3{margin:4px 0}.gl small{color:#536779;font-size:13px}
        .gl .opts{display:flex;gap:5px;margin:5px 0 12px}.gl .opts label{flex:1;margin:0;position:relative}
        .gl .opts input{position:absolute;opacity:0;inset:0;cursor:pointer}
        .gl .opts span{display:flex;justify-content:center;align-items:center;background:#f4f6f9;border:1px solid #e3e7ee;color:#444e5e;border-radius:10px;min-height:45px;font-size:15px;letter-spacing:-.6px}
        .gl .opts input:checked+span{background:#e5f6ef;color:#116047;border-color:#2c9079}
        .gl .opts input:focus-visible+span{outline:2px solid #1b7060}
        .gl .wide{width:100%;margin-top:8px}.gl .cal{display:grid;grid-template-columns:repeat(7,1fr);text-align:center;gap:3px;align-items:center}
        .gl .cal button{padding:0;min-width:0;background:#f5f7fb}.gl .cal button.saved{background:#d9f6e5;color:#145838}.gl .cal button.warn{background:#ffedd5;color:#963b09}
        .gl .cal button[aria-pressed=true]{outline:2px solid #344b64}
        .gl .item{border-top:1px solid #e2e7ea;padding:10px 0;overflow-wrap:anywhere;break-inside:avoid;line-height:1.6;font-size:15px}
        .gl .note{color:#a03c00;white-space:pre-wrap}.gl summary{cursor:pointer;padding:7px 0}
        .gl canvas{width:100%;height:140px;border:1px solid #aab7c3;border-radius:10px;touch-action:none}
        @media print{@page{size:A4;margin:15mm}body{background:white}.top,#adminNav,.gl .screen,.gl button,.gl details{display:none!important}.gl .card{border:none;box-shadow:none;padding:0}.gl .item{font-size:12px}}
        </style>
        <div class="card"><div class="row space"><div><small>${admin?'일반 근무기록지':'바우처 미지원 산모'}</small>
        <h3>${esc(c.mother_name)} 산모님</h3></div><button class="secondary" id="back">목록</button></div>
        <div class="muted">${esc(c.start_date)} 시작 · ${admin?'':'내 '}근무 ${count}일 / 계약 ${c.service_days}일</div>
        <div id="glForm" class="screen"></div></div>
        <div class="card" ${rows.length||admin?'':'hidden'}><div class="row space"><h3>근무내역</h3>${admin?'<button class="secondary" id="glPrint">인쇄 · PDF 저장</button>':''}</div>
        <p>성인 가족 합계 ${sum('adults')}명(연인원) · 연장 ${sum('minutes')}분${c.first_baby?'':' · 큰아이 등원 '+worked.filter(r=>r.child==='등원').length+'일 / 미등원 '+worked.filter(r=>r.child==='미등원').length+'일'} · 특이사항 ${incident}건</p>
        ${rows.map(r=>`<div class="item"><b>${esc(r.work_date)} · ${esc(r.worker_name)}</b>
        <div>${esc(summary(r))}</div><div class="${r.incident?'note':'muted'}">${r.incident?esc(r.note):'특이사항 없음'}</div>
        ${admin?`<details><summary>작성 및 수정 이력 (${r.revision})</summary>${history.filter(h=>h.shift_id===r.id).map(({snapshot:s})=>`<p>${esc(stamp(s.edited_at))} · ${esc(s.worker_name)} · ${esc(s.work_date)}<br>${esc(summary(s))} / ${esc(s.note||'특이사항 없음')}</p>`).join('')}</details>`:''}</div>`).join('')||'아직 저장한 기록이 없습니다.'}
        ${receipt?`<b>산모 확인 완료 · ${esc(stamp(receipt.signed_at))}</b>${admin?`<br><img width="210" alt="산모 서명" src="${esc(receipt.signature)}">`:''}`:
          editable&&count&&(admin||count===c.service_days)?'<details id="glSign"><summary>서비스 종료 시 산모 확인 및 서명</summary><p>위 근무내역과 추가 서비스를 확인했습니다. 서명 후에는 기록을 수정할 수 없습니다.</p><canvas width="800" height="280"></canvas><div class="row"><button class="secondary">다시 쓰기</button><button class="primary">산모 서명 저장</button></div></details>':''}
        </div></section>`;
      const root=main().querySelector('.gl');
      $('back').onclick=()=>admin?adminCases():caregiverHome();
      if(admin)$('glPrint').onclick=()=>window.print();
      if(!admin&&editable)form(c,rows,first,today);
      if($('glSign'))sign($('glSign'),c,rows,admin);
      if(printNow&&admin){await Promise.all([...root.querySelectorAll('img')].map(i=>i.decode().catch(()=>{})));if(root.isConnected)window.print()}
    }catch(e){alertMsg(e.message||'근무기록을 열지 못했습니다. 다시 시도해 주세요.')}
  };
  function form(c,rows,first,today){
    const box=$('glForm'), byDate=new Map(rows.map(r=>[r.work_date,r]));
    let dirty=false,busy=false;
    function show(date,notice=''){
      if(busy||dirty&&!confirm('저장하지 않은 내용이 있습니다. 날짜를 변경할까요?'))return;
      dirty=false;
      const r=byDate.get(date);
      const group=(label,key,options,value)=>`<div role="group" aria-label="${label}"><b>${label}</b><div class="opts">${options.map(([v,t])=>`<label><input type="radio" name="${key}" required value="${v}" ${v===value?'checked':''}><span>${t}</span></label>`).join('')}</div></div>`;
      const same=list=>list.map(x=>[x,x]);
      box.innerHTML=`<details><summary>근무일 · ${date}　▾</summary><div id="glMonth"></div><small>초록은 저장 완료, 주황은 특이사항이 있는 날입니다.</small></details>
        <div role="status" style="color:#116047;margin:5px 0">${notice|| (r?'저장된 기록입니다.':'')}</div>
        <form ${date<first?'hidden':''}>
        ${r?`<details><summary>근무일 수정</summary><input type="date" name="workdate" value="${date}" min="${first}" max="${today}"></details>`:''}
        ${group('근무 여부','attendance',same(['정상근무','단축근무','미근무']),r?.attendance||'정상근무')}
        <div id="glExtra">
        ${group('성인 가족','adults',[[0,'없음'],[1,'1명'],[2,'2명'],[3,'3명 이상']],Math.min(r?.adults||0,3))}
        <input type="number" name="people" aria-label="성인 가족 인원" min="3" max="99" value="${Math.max(3,r?.adults||0)}" inputmode="numeric">
        ${c.first_baby?'':group('큰아이','child',same(['없음','등원','미등원']),r?.child||'없음')}
        ${group('시간 연장','minutes',[[0,'없음'],[30,'30분'],[60,'1시간'],[-1,'직접입력']],r&&![0,30,60].includes(r.minutes)?-1:r?.minutes||0)}
        <input type="number" min="1" max="1440" name="custom" placeholder="연장 시간 (분)" aria-label="연장 시간 (분)" inputmode="numeric" value="${r?.minutes||''}"></div>
        ${group('특이사항','incident',[['no','없음'],['yes','있음']],r?r.incident?'yes':'no':'')}
        <label id="glNote">내용<textarea name="note" maxlength="4000">${esc(r?.note||'')}</textarea></label>
        <button class="primary wide" type="submit">저장하기</button></form>
        ${date<first?'<p>배정 시작일부터 입력할 수 있습니다.</p>':''}`;
      const f=box.querySelector('form'), el=f.elements;
      function toggle(){
        const off=el.attendance.value==='미근무';
        $('glExtra').hidden=off;
        for(const [field,on] of [[el.people,!off&&el.adults.value==='3'],[el.custom,!off&&el.minutes.value==='-1'],[el.note,el.incident.value==='yes']]){
          field.hidden=field.disabled=!on;field.required=on;
        }
        $('glNote').hidden=el.note.disabled;
      }
      f.oninput=()=>{dirty=true;toggle()};toggle();
      function month(m){
        const d=new Date(m+'-01T00:00:00Z'), panel=$('glMonth');
        const shift=n=>new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+n,1)).toISOString().slice(0,7);
        let html='<div class="row space"><button class="secondary" aria-label="지난달">‹</button><b>'+m+'</b><button class="secondary" aria-label="다음달">›</button></div><div class="cal">'+[...'일월화수목금토'].map(t=>'<small>'+t+'</small>').join('')+'<i></i>'.repeat(d.getUTCDay());
        for(;d.toISOString().startsWith(m);d.setUTCDate(d.getUTCDate()+1)){
          const key=d.toISOString().slice(0,10), row=byDate.get(key);
          html+=`<button data-date="${key}" aria-pressed="${date===key}" class="${row?.incident?'warn':row?'saved':''}" ${key>today||key<first?'disabled':''}>${d.getUTCDate()}</button>`;
        }
        panel.innerHTML=html+'</div>';
        const [prev,next]=panel.querySelectorAll('button');
        prev.onclick=()=>month(shift(-1));next.onclick=()=>month(shift(1));
        panel.querySelectorAll('[data-date]').forEach(b=>b.onclick=()=>show(b.dataset.date));
      }
      month(date.slice(0,7));
      f.onsubmit=async e=>{
        e.preventDefault();if(busy)return;
        const data=Object.fromEntries(new FormData(f)), incident=data.incident==='yes';
        if(incident&&!data.note.trim())return alertMsg('특이사항 내용을 입력해주세요.');
        const work_date=data.workdate||date;
        const values={work_date,attendance:data.attendance,adults:Number(data.people||data.adults),child:data.child||'없음',minutes:Number(data.custom||data.minutes),incident,note:incident?data.note.trim():''};
        busy=true;f.inert=true;
        try{
          const table=sb.from('general_shifts');
          await query((r?table.update(values).eq('id',r.id).eq('revision',r.revision):table.insert({...values,case_id:c.id})).select().single());
          dirty=false;
          if(box.isConnected){await window.openCase(c.id,false);if($('glForm')?.showDate)$('glForm').showDate(work_date,'저장되었습니다.')}
        }catch(err){alertMsg(err.code==='23505'?'이미 저장된 날짜입니다. 달력에서 확인해 주세요.':err.code==='PGRST116'?'기록이 변경되었습니다. 새로고침 후 확인해 주세요.':err.message)}
        finally{busy=false;f.inert=false}
      };
    }
    box.showDate=show;show(today);
  }
  function sign(panel,c,rows,admin){
    const canvas=panel.querySelector('canvas'),ctx=canvas.getContext('2d'),[reset,save]=panel.querySelectorAll('button');
    let writing=false,ink=false;
    ctx.lineWidth=4;ctx.lineCap='round';
    const point=e=>[e.offsetX*canvas.width/canvas.clientWidth,e.offsetY*canvas.height/canvas.clientHeight];
    canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);writing=true;ctx.beginPath();ctx.moveTo(...point(e))};
    canvas.onpointermove=e=>{if(writing){ctx.lineTo(...point(e));ctx.stroke();ink=true}};
    canvas.onlostpointercapture=()=>writing=false;
    reset.onclick=()=>{ctx.clearRect(0,0,canvas.width,canvas.height);ink=false};
    save.onclick=async()=>{
      if(!ink)return alertMsg('산모님 서명을 입력해주세요.');
      if(!confirm('근무내역을 확정할까요? 이후 수정할 수 없습니다.'))return;
      save.disabled=true;
      try{
        await query(sb.from('general_receipts').insert({case_id:c.id,signature:canvas.toDataURL(),versions:Object.fromEntries(rows.map(r=>[r.id,r.revision]))}));
        if(panel.isConnected)await window.openCase(c.id,admin);
      }catch(e){alertMsg(e.message);save.disabled=false}
    };
  }
})();
