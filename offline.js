(() => {
  const key = () => 'doldi_cobros_pendientes_' + (db?.app?.options?.projectId || 'sin_proyecto');
  const read = () => JSON.parse(localStorage.getItem(key()) || '[]');
  let busy = false, ready = false, cached = true, pending = false;
  function paint() {
    const el = document.getElementById('offline-status');
    let n = 0; try { n = read().length; } catch (_) {}
    el.hidden = navigator.onLine && !n && !busy && !pending && !cached && ready;
    el.textContent = !navigator.onLine ? 'Sin conexión · Datos guardados en este dispositivo. ' + (n ? n + ' cobro(s) por confirmar. ' : '') + 'Las ventas y gastos requieren conexión.' : busy ? 'Sincronizando cobros…' : n ? n + ' cobro(s) pendientes de confirmar. Se reintentará automáticamente.' : pending ? 'Guardando cambios en la nube…' : !ready ? 'Preparando acceso sin internet…' : cached ? 'Esperando datos actualizados de la nube…' : '';
  }
  window.doldiEncolarCobro = (ids, anterior) => {
    try {
      const q = read(); const id = (anterior?'a:':'v:') + [...new Set(ids)].sort().join(',');
      if (!q.some(x=>x.id===id)) { q.push({id,ids:[...new Set(ids)],anterior}); localStorage.setItem(key(),JSON.stringify(q)); }
      showToast('Cobro guardado como pendiente. Caja se actualizará al sincronizar.'); paint();
    } catch (_) { showToast('No se pudo guardar el cobro localmente.'); }
  };
  async function flush() {
    if (busy || !navigator.onLine || !db) return;
    let ops; try { ops = read(); } catch(e) { console.warn(e); return; }
    if (!ops.length) return;
    busy = true; paint();
    try {
      for (const op of ops) {
        await cobrarDeudasAtomico(op.ids,op.anterior);
        localStorage.setItem(key(),JSON.stringify(read().filter(x=>x.id!==op.id)));
      }
    } catch(e) { console.warn('Cobro pendiente',e); }
    finally { busy=false; paint(); }
  }
  addEventListener('online',()=>{paint();flush();}); addEventListener('offline',paint);
  addEventListener('storage',paint);
  if (db) db.collection('doldichipa').doc('caja').onSnapshot({includeMetadataChanges:true},s=>{cached=s.metadata.fromCache;pending=s.metadata.hasPendingWrites;paint();},()=>{cached=true;paint();});
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./OneSignalSDKWorker.js').then(()=>navigator.serviceWorker.ready).then(reg=>{ready=true;paint();}).catch(e=>{console.warn(e);paint();});
  }
  setInterval(()=>{paint();flush();},15000); paint(); flush();
})();
