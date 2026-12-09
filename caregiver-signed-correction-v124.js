(() => {
  if (window.__BESTMOM_SIGNED_CHECK_CORRECTION__) return;
  window.__BESTMOM_SIGNED_CHECK_CORRECTION__ = true;
  const previous = window.openDay;
  const groups = [
    ['inc','incision_status',true],['breast','breast_status',true],['urine','urination_bowel_status',true],
    ['sitz','sitz_bath'],['sleep','sleep_status'],['stool','stool_status'],['bath','bath_cord_status'],
    ['twin2Sleep','sleep_status',false,true],['twin2Stool','stool_status',false,true],['twin2Bath','bath_cord_status',false,true]
  ];
  const numbers = [
    ['meal','meal_count',3],['snack','snack_count',1],['temp','baby_temp',null,true],
    ['bf','breastfeed_count',30],['fc','formula_count',30],['fml','formula_ml',500],
    ['twin2Temp','baby_temp',null,true,true],['twin2Bf','breastfeed_count',30,false,true],
    ['twin2Fc','formula_count',30,false,true],['twin2Ml','formula_ml',500,false,true]
  ];
  const eq = (a,b) => JSON.stringify(a)===JSON.stringify(b);
  function controls(card) {
    const out=[];
    for(const [name,key,multiple,twin] of groups) {
      const inputs=[...card.querySelectorAll('input[name="'+name+'"]')];
      if(!inputs.length) continue;
      out.push({key,twin,inputs,read:()=>multiple?inputs.filter(x=>x.checked).map(x=>x.value):inputs.find(x=>x.checked)?.value||null});
    }
    for(const [id,key,max,decimal,twin] of numbers) {
      const input=card.querySelector('#'+id);
      if(!input) continue;
      out.push({key,twin,inputs:[input],read:()=>{
        if(input.validity.badInput) throw new Error('숫자 입력을 확인해주세요.');
        if(input.value==='')return null;
        const n=Number(input.value);
        if(!Number.isFinite(n))throw new Error('숫자 입력을 확인해주세요.');
        return n;
      },validate:n=>{
        if(n!==null && (n<0 || (!decimal&&!Number.isInteger(n)) || (max!==null&&n>max))) {
          input.focus();
          throw new Error('입력 횟수 또는 용량을 확인해주세요.');
        }
      }});
    }
    return out;
  }
  window.openDay=async function signedCheckCorrection(day,adminMode) {
    await previous(day,adminMode);
    const record=currentRecord, service=currentCase, card=document.querySelector('#day > .card');
    if(!card||!record?.id||!record.locked||!service?.id||Number(record.service_day)!==Number(day))return;
    if(adminMode) {
      const {data,error}=await sb.from('record_audit').select('created_at').eq('record_id',record.id).eq('action','caregiver_signed_record_corrected').order('created_at',{ascending:false}).limit(1);
      if(!error&&data?.length&&card.isConnected&&currentRecord?.id===record.id) {
        const note=document.createElement('div');note.className='notice';
        note.textContent='관리사님이 서명 이후 기록 항목을 수정했습니다. 기존 서명은 원래 기록에 대한 확인이며 변경 이력은 보관됩니다. 최종 수정: '+new Date(data[0].created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
        card.prepend(note);
      }
      return;
    }
    if(me?.role!=='caregiver'||service.status!=='active'||service.final_completed_at||record.created_by!==me.id)return;
    const fields=controls(card);
    if(!fields.length)return;
    const top=document.createElement('div');top.className='mt';top.dataset.signedCorrectionTop='1';
    const hint=document.createElement('p');hint.className='muted';hint.textContent='서명 완료된 기록입니다. 빠뜨린 체크나 수치 입력은 수정할 수 있습니다.';
    const edit=document.createElement('button');edit.type='button';edit.className='secondary full';edit.textContent='기록 수정';
    const bottom=document.createElement('div');bottom.className='mt';bottom.dataset.signedCorrectionBottom='1';bottom.hidden=true;bottom.style.display='none';
    const save=document.createElement('button');save.type='button';save.className='primary full mt';save.textContent='저장';
    const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary full mt';cancel.textContent='수정 취소';
    top.append(edit,hint);bottom.append(cancel,save);
    const old=[...card.querySelectorAll('.notice')].find(x=>x.textContent.trim()==='서명 완료되어 수정할 수 없습니다.');
    old?.remove();
    // Insert immediately after the full service-date block (including its own save button).
    let dateBlock=card.querySelector('#serviceDate');
    while(dateBlock?.parentElement&&dateBlock.parentElement!==card)dateBlock=dateBlock.parentElement;
    if(dateBlock?.parentElement===card) {
      dateBlock.after(top);
      for(const el of dateBlock.querySelectorAll('div')) {
        if(el.textContent==='서명 완료 후에도 제공일자만 수정할 수 있습니다. 기존 서명과 입력내용은 유지됩니다.')el.textContent='제공일자는 위 버튼으로 별도 수정할 수 있습니다.';
      }
    } else card.prepend(top);
    card.append(bottom);
    let baseline, busy=false, frozen=[];
    edit.onclick=()=>{
      baseline=fields.map(f=>f.read());
      for(const f of fields)for(const input of f.inputs)input.disabled=false;
      frozen=[...card.querySelectorAll('[data-complete-case],[data-save-service-date],#serviceDate')].map(el=>[el,el.disabled]);
      for(const [el] of frozen)el.disabled=true;
      edit.hidden=true;edit.style.display='none';bottom.hidden=false;bottom.style.display='';
      hint.textContent='실제 제공한 내용만 수정해주세요. 기존 산모 서명은 변경되지 않으며, 서명 이후 수정한 내용은 별도 이력으로 남습니다.';
    };
    cancel.onclick=()=>{if(!busy)window.openDay(day,false);};
    save.onclick=async()=>{
      if(busy||!card.isConnected||currentRecord?.id!==record.id||currentCase?.id!==service.id)return;
      const changes={}, twin={};
      try {
        fields.forEach((f,i)=>{
          const value=f.read();
          if(eq(value,baseline[i]))return;
          f.validate?.(value);
          (f.twin?twin:changes)[f.key]=value;
        });
        if(Object.keys(twin).length)changes.twin_baby2=twin;
        if(!Object.keys(changes).length){alertMsg('변경한 내용이 없습니다.');return;}
        if(!window.confirm('실제로 제공한 내용에 맞게 수정하시겠습니까?\n기존 서명은 유지되며 수정한 내용과 시간이 별도로 기록됩니다.'))return;
        busy=true;save.disabled=true;cancel.disabled=true;
        const {data,error}=await sb.rpc('caregiver_correct_signed_checks',{p_case_id:service.id,p_service_day:Number(day),p_expected_updated_at:record.updated_at,p_changes:changes});
        if(error)throw error;
        alertMsg(data?'수정사항을 저장했습니다. 기존 서명은 그대로 유지됩니다.':'변경한 내용이 없습니다.');
        if(card.isConnected&&currentCase?.id===service.id)await window.openDay(day,false);
      } catch(error) {
        alertMsg(error?.message||'수정사항을 저장하지 못했습니다. 다시 시도해주세요.');
      } finally {busy=false;save.disabled=false;cancel.disabled=false;}
    };
  };
})();