// Versión de este archivo, tomada del "?v=..." con el que lo carga index.html.
const _APP_V = (document.currentScript && ((document.currentScript.src.match(/[?&]v=([^&]+)/)) || [])[1]) || null;

/* ================= PRODUCTOS (dinámico) ================= */
// Los productos ya no están fijos en el código: se cargan desde la nube
// (colección doldichipa_productos) y se administran desde la pestaña "Productos".
// La primera vez que se conecta una base de datos nueva, se crean automáticamente
// los 3 productos originales (chipa, factura, sándwich) para no perder compatibilidad.
function productosSemilla() {
  return [{
      id: 'chipa',
      label: 'Chipá',
      emoji: '🧀',
      unit: 'docenas',
      pricingMode: 'variantes',
      variantes: [{
          key: 'media',
          label: 'Media docena',
          qty: 0.5
        },
        {
          key: 'docena',
          label: 'Una docena',
          qty: 1
        },
        {
          key: 'docenaymedia',
          label: 'Docena y media',
          qty: 1.5
        },
      ],
      packSize: 18,
      packLabel: 'bolsa',
      orden: 0
    },
    {
      id: 'factura',
      label: 'Factura',
      emoji: '🥐',
      unit: 'docenas',
      pricingMode: 'variantes',
      variantes: [{
          key: 'media',
          label: 'Media docena',
          qty: 0.5
        },
        {
          key: 'docena',
          label: 'Una docena',
          qty: 1
        },
        {
          key: 'docenaymedia',
          label: 'Docena y media',
          qty: 1.5
        },
      ],
      packSize: 18,
      packLabel: 'bolsa',
      orden: 1
    },
    {
      id: 'sandwich',
      label: 'Sándwich de chipá',
      emoji: '🥪',
      unit: 'unidades',
      pricingMode: 'libre',
      variantes: [],
      packSize: null,
      packLabel: null,
      orden: 2
    }
  ];
}

function prodIconHtml(id, size) {
  const p = STATE.productos[id];
  const emoji = (p && p.emoji) ? p.emoji : '📦';
  return `<span style="font-size:${size||18}px; line-height:1;">${emoji}</span>`;
}

let STATE = {
  productos: {},
  stock: {},
  precios: {},
  ventas: [],
  remis: [],
  premios: [],
  clientes: [],
  pedidos: [],
  debo: [],
  cobrar: [],
  caja: {
    total: 0
  },
  puntosPorMil: 1,
  controlStock: false // apagado: se vende sin límite y el stock no se descuenta
};
let db = null;
// Mientras no llegaron las ventas, los gastos y la caja, Inicio muestra "Cargando…"
// en vez de $0 y "no hay movimientos" (que parece que se perdió todo).
let _cargado = { ventas: false, remis: false, caja: false };
function cargandoDatos() {
  return !!getSavedFirebaseConfig() && !(_cargado.ventas && _cargado.remis && _cargado.caja);
}
function terminoCarga(clave) {
  if (_cargado[clave]) return;
  _cargado[clave] = true;
  if (!cargandoDatos()) programarVistas('inicio');
}
let firebaseConnected = false;

/* ================= FIREBASE / NUBE ================= */
function getSavedFirebaseConfig() {
  try {
    return JSON.parse(localStorage.getItem('doldi_fb_config') || 'null');
  } catch (e) {
    return null;
  }
}

function updateConnStatus(ok) {
  const dot = document.getElementById('drawer-conn-dot');
  if (dot) dot.style.background = ok ? 'var(--green)' : 'var(--red)';
  const title = document.getElementById('config-status-title');
  const desc = document.getElementById('config-status-desc');
  if (title) title.textContent = ok ? '🟢 Conectado a la nube' : '🔴 No conectado a la nube';
  if (desc) desc.textContent = ok ?
    'Los datos se comparten en vivo con todos los celulares conectados.' :
    'Sin conectar, los datos NO se comparten entre celulares y se pierden al cerrar.';
}

async function seedProductosSiHaceFalta() {
  try {
    const metaRef = db.collection('doldichipa').doc('productos_meta');
    const metaDoc = await metaRef.get({ source: "server" });
    if (metaDoc.exists) return;
    const batch = db.batch();
    productosSemilla().forEach(def => {
      const {
        id,
        ...resto
      } = def;
      batch.set(db.collection('doldichipa_productos').doc(id), resto);
    });
    batch.set(metaRef, {
      seeded: true,
      seededAt: Date.now()
    });
    await batch.commit();
  } catch (e) {
    // Si falla, el usuario simplemente ve la lista de productos vacía y puede
    // cargarlos a mano desde la pestaña Productos.
  }
}

function attachListeners() {
  if (!db) return;
  // La comprobación de productos se hace después de recibir la primera lista.
  let seedChecked = false;
  db.collection('doldichipa_productos').onSnapshot({includeMetadataChanges:true}, snap => {
    const nuevos = {};
    snap.docs.forEach(d => {
      nuevos[d.id] = {
        id: d.id,
        ...d.data()
      };
    });
    STATE.productos = nuevos;
    programarVistas('productos','stock','precios','ventas','pedidos','inicio','clientes','debe');
    if (!seedChecked && !snap.metadata.fromCache) { seedChecked = true; seedProductosSiHaceFalta(); }
  }, () => {
    showToast('No se pudo leer la lista de productos');
  });
  db.collection('doldichipa').doc('stock').onSnapshot(doc => {
    STATE.stock = doc.exists ? doc.data() : {};
    programarVistas('stock','pedidos');
  }, () => {
    showToast('No se pudo leer el stock de la nube');
  });
  db.collection('doldichipa').doc('ajustes').onSnapshot(doc => {
    STATE.controlStock = !!(doc.exists && doc.data().controlStock === true);
    programarVistas('stock');
  }, () => {
    showToast('No se pudieron leer los ajustes de la nube');
  });
  db.collection('doldichipa').doc('precios').onSnapshot(doc => {
    STATE.precios = doc.exists ? doc.data() : {};
    programarVistas('precios','stock','pedidos');
  }, () => {
    showToast('No se pudieron leer los precios de la nube');
  });
  db.collection('doldichipa_pedidos').onSnapshot(snap => {
    STATE.pedidos = snap.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));
    programarVistas('pedidos','inicio','stock','ventas');
  }, () => {
    showToast('No se pudieron leer los pedidos de la nube');
  });
  // Deudas anteriores que te deben (del cuaderno de antes del sistema): no son
  // ventas, así que no suman a "Vendiste" ni tocan el stock.
  db.collection('doldichipa_cobrar').orderBy('creadoTs', 'asc').onSnapshot(snap => {
    STATE.cobrar = snap.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));
    programarVistas('debe','inicio','mas');
  }, () => {
    showToast('No se pudieron leer las deudas anteriores');
  });
  db.collection('doldichipa_debo').orderBy('creadoTs', 'asc').onSnapshot(snap => {
    STATE.debo = snap.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));
    programarVistas('debo','inicio','mas');
  }, () => {
    showToast('No se pudieron leer las deudas de la nube');
  });
  db.collection('doldichipa').doc('caja').onSnapshot(doc => {
    // Compatible con la versión anterior (que guardaba efectivo/transferencia
    // por separado): si existe ese formato viejo, se suma para armar el total.
    const d = doc.exists ? doc.data() : {};
    const total = (typeof d.total === 'number') ? d.total : ((d.efectivo || 0) + (d.transferencia || 0));
    STATE.caja = {
      total
    };
    programarVistas('caja','inicio','mas');
    terminoCarga('caja');
  }, () => {
    terminoCarga('caja');
    showToast('No se pudo leer la caja de la nube');
  });
  db.collection('doldichipa_ventas').orderBy('ts', 'desc').limit(1000).onSnapshot(snap => {
    STATE.ventas = snap.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));
    programarVistas('ventas','stock','debe','inicio','mas');
    terminoCarga('ventas');
  }, () => {
    terminoCarga('ventas');
    showToast('No se pudo leer el historial de ventas');
  });
  db.collection('doldichipa_remis').orderBy('ts', 'desc').limit(1000).onSnapshot(snap => {
    STATE.remis = snap.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));
    programarVistas('remis','ventas','inicio');
    terminoCarga('remis');
  }, () => {
    terminoCarga('remis');
    showToast('No se pudo leer los movimientos de Remis');
  });
  db.collection('doldichipa_premios').orderBy('costoPuntos', 'asc').onSnapshot(snap => {
    STATE.premios = snap.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));
    programarVistas('clientes','checkout');
  }, () => {
    showToast('No se pudo leer el catálogo de premios');
  });
  db.collection('doldichipa_clientes').onSnapshot(snap => {
    STATE.clientes = snap.docs.map(d => ({
      dni: d.id,
      ...d.data()
    }));
    programarVistas('clientes');
  }, () => {
    showToast('No se pudo leer la lista de clientes');
  });
  db.collection('doldichipa').doc('puntosConfig').onSnapshot(doc => {
    STATE.puntosPorMil = doc.exists && doc.data().porMil ? doc.data().porMil : 1;
    programarVistas('clientes');
  }, () => {
    showToast('No se pudo leer la configuración de puntos');
  });
}

function initFirebase(cfg) {
  try {
    if (!firebase.apps || !firebase.apps.length) {
      firebase.initializeApp(cfg);
    }
    db = firebase.firestore();
    // Guarda una copia de los datos en el celular: al abrir la app se muestra al
    // instante lo último que había y después se actualiza con la nube. Sin esto,
    // cada vez que se abre hay que esperar a que lleguen todos los datos.
    try {
      db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
    } catch (e) {}
    firebaseConnected = true;
    updateConnStatus(true);
    attachListeners();
  } catch (e) {
    firebaseConnected = false;
    db = null;
    _cargado = { ventas: true, remis: true, caja: true };
    updateConnStatus(false);
    renderInicio();
    showToast('No se pudo conectar. Revisá el texto pegado.');
  }
}

function conectarFirebase() {
  const raw = document.getElementById('config-input').value.trim();
  if (!raw) {
    showToast('Pegá primero la configuración de Firebase');
    return;
  }
  let cfg;
  try {
    cfg = new Function('return (' + raw + ')')();
  } catch (e) {
    showToast('No pude leer ese texto, revisá que copiaste todo el bloque');
    return;
  }
  if (!cfg || !cfg.apiKey || !cfg.projectId) {
    showToast('Falta apiKey o projectId en lo que pegaste');
    return;
  }
  localStorage.setItem('doldi_fb_config', JSON.stringify(cfg));
  initFirebase(cfg);
  showToastExito('Conectado a la nube');
  irATab('stock');
}

/* ================= NOTIFICACIONES ENTRE CELULARES (OneSignal) ================= */
const PERSONAS = ['Joaquín', 'Belén'];

function otraPersona(nombre) {
  return PERSONAS.find(p => p !== nombre) || null;
}

function renderQuienSoyOpts() {
  const wrap = document.getElementById('quien-soy-opts');
  if (!wrap) return;
  const actual = localStorage.getItem('doldi_quien_soy');
  wrap.innerHTML = PERSONAS.map(nombre => {
    const activo = actual === nombre;
    return `<div class="qty-btn" style="${activo?'background:var(--orange-soft); border-color:var(--orange);':''}" onclick="elegirQuienSoy('${nombre}')">${nombre}${activo?' ✓':''}</div>`;
  }).join('');
}

function elegirQuienSoy(nombre) {
  localStorage.setItem('doldi_quien_soy', nombre);
  renderQuienSoyOpts();
  aplicarQuienSoyGuardado();
  showToastExito('Listo, quedaste como ' + nombre);
}

// Le avisa a OneSignal quién es esta persona (para poder mandarle avisos
// específicamente a "la otra"). Se llama al elegir el nombre y también al
// cargar la app, una vez que el SDK de OneSignal terminó de iniciar.
function aplicarQuienSoyGuardado() {
  const nombre = localStorage.getItem('doldi_quien_soy');
  if (!nombre || !window.OneSignalDeferred) return;
  window.OneSignalDeferred.push(async function(OneSignal) {
    try {
      await OneSignal.Notifications.requestPermission();
      await OneSignal.User.addTag('persona', nombre);
    } catch (e) {
      // Si el navegador bloquea los permisos no pasa nada grave, seguimos igual.
    }
  });
}

// URL de la función de Netlify que reenvía el aviso a OneSignal de forma
// segura (la clave secreta vive en Netlify, nunca acá ni en GitHub).
// Se actualiza una sola vez, cuando Netlify te da la URL de tu sitio.
const NOTIFICAR_URL = 'https://fanciful-frangipane-0ae108.netlify.app/.netlify/functions/notificar';

// Avisa a "la otra persona" que hay un pedido nuevo para preparar. Si este
// celular no tiene configurado quién es, o todavía no se conectó Netlify,
// no hace nada (no bloquea ni molesta con errores).
async function notificarPedidoNuevo(pedido) {
  const yo = localStorage.getItem('doldi_quien_soy');
  const destino = otraPersona(yo);
  if (!yo || !destino || !NOTIFICAR_URL || NOTIFICAR_URL.includes('PEGAR_ACA')) return;
  try {
    const resp = await fetch(NOTIFICAR_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        destino,
        titulo: 'DoldiChipa',
        mensaje: (pedido.cliente ? pedido.cliente + ': ' : '') + resumenItemsPedido(pedido.items)
      })
    });
    if (!resp.ok) {
      const detalle = await resp.text().catch(() => '');
      console.error('Fallo al notificar:', resp.status, detalle);
      showToast('Pedido guardado, pero no se pudo avisar por notificación');
    }
  } catch (e) {
    console.error('Fallo al notificar:', e);
    showToast('Pedido guardado, pero no se pudo avisar por notificación');
  }
}

/* ================= STORAGE (lee/escribe en la nube) ================= */
async function saveStock() {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return false;
  }
  try {
    await db.collection('doldichipa').doc('stock').set(STATE.stock);
    return true;
  } catch (e) {
    showToast('No se pudo guardar el stock, revisá tu conexión');
    return false;
  }
}
async function savePrecios() {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return false;
  }
  try {
    await db.collection('doldichipa').doc('precios').set(STATE.precios);
    return true;
  } catch (e) {
    showToast('No se pudieron guardar los precios');
    return false;
  }
}
async function saveCaja(delta) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return false;
  }
  try {
    const ref = db.collection('doldichipa').doc('caja');
    if (typeof delta === 'number') {
      await db.runTransaction(async tx => {
        const doc = await tx.get(ref);
        tx.set(ref, { total: saldoCajaDocumento(doc) + delta }, { merge: true });
      });
    } else {
      await ref.set(STATE.caja);
    }
    return true;
  } catch (e) {
    showToast('No se pudo guardar la caja');
    return false;
  }
}
async function addVenta(venta) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return false;
  }
  try {
    await db.collection('doldichipa_ventas').add(venta);
    return true;
  } catch (e) {
    showToast('No se pudo guardar la venta');
    return false;
  }
}
async function addRemisMov(mov) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return false;
  }
  try {
    await db.collection('doldichipa_remis').add(mov);
    return true;
  } catch (e) {
    showToast('No se pudo guardar el movimiento');
    return false;
  }
}

/* ================= CLIENTES Y PUNTOS ================= */
const DIAS_VENCIMIENTO_PUNTOS = 60;

function puntosVigentes(cliente) {
  if (!cliente) return 0;
  if (!cliente.ultimaCompra) return cliente.puntos || 0;
  const dias = (Date.now() - cliente.ultimaCompra) / (1000 * 60 * 60 * 24);
  return dias > DIAS_VENCIMIENTO_PUNTOS ? 0 : (cliente.puntos || 0);
}

async function buscarCliente(dni) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return null;
  }
  try {
    const doc = await db.collection('doldichipa_clientes').doc(dni).get();
    if (!doc.exists) return null;
    return {
      dni,
      ...doc.data()
    };
  } catch (e) {
    showToast('No se pudo buscar el cliente');
    return null;
  }
}

async function guardarCliente(dni, data) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return false;
  }
  try {
    await db.collection('doldichipa_clientes').doc(dni).set(data, {
      merge: true
    });
    return true;
  } catch (e) {
    showToast('No se pudo guardar el cliente');
    return false;
  }
}

async function guardarConfigPuntos() {
  const input = document.getElementById('config-puntos-input');
  const val = Number(input.value);
  if (!val || val <= 0) {
    input.style.borderColor = 'var(--red)';
    showToast('Ingresá un número válido');
    return;
  }
  input.style.borderColor = 'var(--border)';
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }
  showToastExito('Configuración guardada');
  try {
    await db.collection('doldichipa').doc('puntosConfig').set({
      porMil: val
    }, {
      merge: true
    });
  } catch (e) {
    showToast('⚠️ No llegó a guardarse en la nube, revisá la configuración');
  }
}

async function addPremio(premio) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return false;
  }
  try {
    await db.collection('doldichipa_premios').add(premio);
    return true;
  } catch (e) {
    showToast('No se pudo guardar el premio');
    return false;
  }
}

async function eliminarPremio(id) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return false;
  }
  try {
    await db.collection('doldichipa_premios').doc(id).delete();
    return true;
  } catch (e) {
    showToast('No se pudo eliminar el premio');
    return false;
  }
}

/* ================= UTIL ================= */
function fmtMoney(n) {
  n = Number(n) || 0;
  return '$' + n.toLocaleString('es-AR', {
    maximumFractionDigits: 0
  });
}

// Muestra una cantidad de forma compacta, sin unidad: 17.5 -> "17 ½", 0.5 -> "½", 17 -> "17"
function fmtNumCorto(qty) {
  qty = Number(qty) || 0;
  const entero = Math.floor(qty);
  const media = (qty - entero) >= 0.49;
  if (entero === 0 && media) return '½';
  return entero + (media ? ' ½' : '');
}

// Muestra una cantidad junto con la unidad del producto: 17.5 -> "17 ½ docenas"
function fmtCantidad(prod, qty) {
  const p = STATE.productos[prod];
  const unit = p ? p.unit : 'unidades';
  return fmtNumCorto(qty) + ' ' + unit;
}

// Precio de referencia "por unidad de stock" de un producto, usado para
// proyectar cuánto vale el stock disponible.
function precioRefPorUnidad(prod) {
  const p = STATE.productos[prod];
  const pr = STATE.precios[prod] || {};
  if (!p) return 0;
  if (p.pricingMode === 'libre') return pr.unidad || 0;
  const uno = (p.variantes || []).find(v => v.qty === 1);
  if (uno) return pr[uno.key] || 0;
  const v0 = (p.variantes || [])[0];
  if (v0 && v0.qty > 0) return (pr[v0.key] || 0) / v0.qty;
  return 0;
}

function formatMiles(el) {
  const digits = el.value.replace(/\D/g, '');
  el.value = digits ? Number(digits).toLocaleString('es-AR') : '';
}

function parseMiles(val) {
  return Number(String(val || '').replace(/\D/g, '')) || 0;
}

// Ya no hay carteles flotantes. Lo que antes salía como cartelito ahora se muestra
// donde corresponde, sin tapar nada:
//  - Errores de un formulario (falta un dato, etc.): escritos en rojo dentro del
//    mismo formulario abierto.
//  - Fallas reales (no hay conexión, algo no se guardó en la nube): una barra roja
//    arriba que se cierra tocándola. Se deja ésta a propósito: si algo no se guarda
//    y no hay ningún aviso, se pierde plata sin enterarte.
function showToast(msg) {
  if (/nube|No se pudo|no llegó|conectar|conexión/i.test(msg)) {
    mostrarAvisoFalla(msg);
    return;
  }
  const abiertos = Array.from(document.querySelectorAll('.overlay.show'));
  if (!abiertos.length) return;
  const arriba = abiertos.reduce((a, b) => (Number(b.style.zIndex) || 0) >= (Number(a.style.zIndex) || 0) ? b : a);
  const sheet = arriba.querySelector('.sheet');
  if (!sheet) return;
  let e = sheet.querySelector('.form-error');
  if (!e) {
    e = document.createElement('div');
    e.className = 'form-error';
    e.setAttribute('role', 'alert');
    sheet.appendChild(e);
  }
  e.textContent = msg;
}

function mostrarAvisoFalla(msg) {
  let barra = document.getElementById('aviso-falla');
  if (!barra) {
    barra = document.createElement('div');
    barra.id = 'aviso-falla';
    barra.className = 'aviso-falla';
    barra.onclick = () => barra.remove();
    document.body.appendChild(barra);
  }
  barra.textContent = msg.replace(/^⚠️\s*/, '') + '  ✕';
  clearTimeout(barra._h);
  barra._h = setTimeout(() => barra.remove(), 9000);
}

// El error de un formulario se borra apenas se vuelve a escribir en él.
document.addEventListener('input', ev => {
  const sheet = ev.target.closest && ev.target.closest('.sheet');
  const e = sheet && sheet.querySelector('.form-error');
  if (e) e.remove();
});

function showToastExito(msg) {}

function cerrarModal(id) {
  document.getElementById(id).classList.remove('show');
  document.querySelectorAll('#' + id + ' .form-error').forEach(e => e.remove());
}

// Ventana de confirmación propia de la app (con el mismo estilo que todo lo
// demás), en vez del cartel genérico del navegador con la URL del sitio.
function confirmarAccion(titulo, mensaje, onAceptar) {
  document.getElementById('confirm-generico-titulo').textContent = titulo;
  document.getElementById('confirm-generico-mensaje').textContent = mensaje;
  const btn = document.getElementById('confirm-generico-btn');
  btn.onclick = () => {
    cerrarModal('overlay-confirm-generico');
    onAceptar();
  };
  mostrarOverlay('overlay-confirm-generico');
}

// Todas las ventanas emergentes (.overlay) comparten el mismo z-index en el CSS,
// así que si una se abre desde adentro de otra (ej: "Elegir producto" desde
// "Nuevo pedido"), sin esto quedaría tapada por la que ya estaba abierta según
// el orden en el HTML. Con este contador, la que se abrió última siempre queda
// arriba de todas.
let overlayZTop = 50;

function mostrarOverlay(id) {
  const el = document.getElementById(id);
  overlayZTop++;
  el.style.zIndex = overlayZTop;
  el.querySelectorAll('.form-error').forEach(e => e.remove());
  el.classList.add('show');
}

function toggleAccordion(bodyId, group) {
  const body = document.getElementById(bodyId);
  const header = document.querySelector('.acc-header[data-target="' + bodyId + '"][data-group="' + group + '"]');
  const wasOpen = body.classList.contains('show');
  if (wasOpen) {
    body.classList.remove('show');
    header.classList.remove('open');
  } else {
    body.classList.add('show');
    header.classList.add('open');
  }
}

/* ================= DRAWER ================= */
function toggleDrawer() {
  if (esModoRepartidor()) return;
  irATab('mas');
  return;
  document.getElementById('drawer').classList.add('show');
  document.getElementById('drawerOverlay').classList.add('show');
  const nav = document.getElementById('bottomNav');
  if (nav) nav.style.display = 'none';
}

function closeDrawer() {
  document.getElementById('drawer').classList.remove('show');
  document.getElementById('drawerOverlay').classList.remove('show');
  const nav = document.getElementById('bottomNav');
  if (nav) nav.style.display = 'flex';
}

/* ================= MODO REPARTIDOR ================= */
// Vista reducida para el celular de quien hace el delivery. Solo oculta
// pantallas en ese celular (se guarda ahí mismo); salir requiere el PIN.
const TABS_REPARTIDOR = ['pedidos', 'clientes'];

function esModoRepartidor() {
  try { return localStorage.getItem('doldi_modo') === 'repartidor'; } catch (e) { return false; }
}

function aplicarModoRepartidor() {
  document.body.classList.toggle('modo-repartidor', esModoRepartidor());
}

function activarModoRepartidor() {
  const input = document.getElementById('repartidor-pin-nuevo');
  const pin = (input.value || '').trim();
  if (!/^\d{4,6}$/.test(pin)) {
    input.style.borderColor = 'var(--red)';
    showToast('El PIN tiene que ser de 4 a 6 números');
    return;
  }
  input.style.borderColor = 'var(--border)';
  try {
    localStorage.setItem('doldi_pin_repartidor', pin);
    localStorage.setItem('doldi_modo', 'repartidor');
  } catch (e) {
    showToast('No se pudo activar en este celular');
    return;
  }
  input.value = '';
  aplicarModoRepartidor();
  irATab('pedidos');
}

function salirModoRepartidorUI() {
  document.getElementById('pin-salir-input').value = '';
  document.getElementById('pin-salir-input').style.borderColor = 'var(--border)';
  mostrarOverlay('overlay-pin-salir');
}

function confirmarSalirModoRepartidor() {
  const input = document.getElementById('pin-salir-input');
  let guardado = null;
  try { guardado = localStorage.getItem('doldi_pin_repartidor'); } catch (e) {}
  if (!guardado || input.value.trim() !== guardado) {
    input.style.borderColor = 'var(--red)';
    showToast('PIN incorrecto');
    return;
  }
  try { localStorage.removeItem('doldi_modo'); } catch (e) {}
  cerrarModal('overlay-pin-salir');
  aplicarModoRepartidor();
  renderBottomNav();
}

/* ================= TABS ================= */
/* ================= BARRA INFERIOR (accesos rápidos personalizables) ================= */

// Ícono e nombre de cada sección, para armar tanto la barra de abajo como
// la lista de "elegí tus 4 favoritas" en Configuración. Se reutilizan los
// mismos íconos que ya tiene el menú lateral, para que se vea todo igual.
const TABS_INFO = {
  pedidos: { label: 'Pedidos', icono: '<path d="M9 2h6a1 1 0 0 1 1 1v1h1a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h1V3a1 1 0 0 1 1-1z"/><path d="M9 11h6M9 15h6M9 7h2"/>' },
  remis: { label: 'Gastos', icono: '<path d="M3 7a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v1h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="16" cy="13" r="1.3" fill="currentColor" stroke="none"/>' },
  caja: { label: 'Caja', icono: '<rect x="2" y="6" width="20" height="13" rx="2"/><path d="M2 10h20"/><circle cx="7" cy="14.5" r="1" fill="currentColor" stroke="none"/>' },
  stock: { label: 'Stock', icono: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>' },
  productos: { label: 'Productos', icono: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>' },
  precios: { label: 'Precios', icono: '<path d="M20.59 13.41L11 3.83 3.83 11l9.58 9.59a2 2 0 0 0 2.83 0l4.35-4.35a2 2 0 0 0 0-2.83z"/><circle cx="7.5" cy="7.5" r="1"/>' },
  ventas: { label: 'Ventas', icono: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-4"/>' },
  debe: { label: 'Debe', icono: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4l3 2"/>' },
  debo: { label: 'Debo', icono: '<path d="M17 9V7a4 4 0 0 0-8 0v2"/><rect x="5" y="9" width="14" height="12" rx="2"/><path d="M12 14v3"/>' },
  clientes: { label: 'Clientes', icono: '<path d="M12 2l2.6 6.5L21 9l-5 4.4L17.5 21 12 17.3 6.5 21 8 13.4 3 9l6.4-.5z"/>' },
  config: { label: 'Configuración', icono: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>' }
};

function accesosRapidosGuardados() {
  try {
    const guardado = JSON.parse(localStorage.getItem('doldi_accesos_rapidos') || 'null');
    if (Array.isArray(guardado) && guardado.length > 0) return guardado;
  } catch (e) {}
  // Por defecto, antes de que el usuario elija los suyos.
  return ['pedidos', 'ventas', 'remis', 'caja'];
}

function renderBottomNav() {
  const nav = document.getElementById('bottomNav');
  if (!nav) return;
  const activa = document.querySelector('.tab-panel.active');
  const activaId = activa ? activa.id.replace('tab-', '') : '';
  const repartidor = esModoRepartidor();
  const grupo = repartidor ? activaId : ({ inicio: 'inicio', pedidos: 'pedidos', remis: 'graficos', ventas: 'graficos' }[activaId] || 'mas');
  const svg = ic => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ic}</svg>`;
  const item = (key, label, ic, accion) => `<button class="bottom-nav-item ${grupo === key ? 'active' : ''}" onclick="${accion}">${svg(ic)}<span>${label}</span></button>`;

  if (repartidor) {
    nav.innerHTML = item('pedidos', 'Pedidos', TABS_INFO.pedidos.icono, "irATab('pedidos')") +
      item('clientes', 'Clientes', TABS_INFO.clientes.icono, "irATab('clientes')");
    return;
  }
  nav.innerHTML =
    item('inicio', 'Inicio', '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>', "irATab('inicio')") +
    item('pedidos', 'Pedidos', TABS_INFO.pedidos.icono, "irATab('pedidos')") +
    `<div class="bottom-nav-centro"><button class="bottom-nav-fab" onclick="mostrarOverlay('overlay-agregar')" aria-label="Agregar">${svg('<path d="M12 5v14M5 12h14"/>')}</button></div>` +
    item('graficos', 'Gráficos', '<path d="M21 12A9 9 0 1 1 12 3v9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>', "irATab('remis')") +
    item('mas', 'Más', '<path d="M4 6h16M4 12h16M4 18h16"/>', activaId === 'mas' ? "irATab('inicio')" : "irATab('mas')");
}

function toggleAccesoRapido(id) {
  let elegidos = accesosRapidosGuardados();
  if (elegidos.includes(id)) {
    elegidos = elegidos.filter(x => x !== id);
  } else {
    if (elegidos.length >= 4) {
      showToast('Ya elegiste 4. Sacá una para agregar otra.');
      return;
    }
    elegidos.push(id);
  }
  localStorage.setItem('doldi_accesos_rapidos', JSON.stringify(elegidos));
  renderAccesosRapidosLista();
  renderBottomNav();
}

function renderAccesosRapidosLista() {
  const wrap = document.getElementById('accesos-rapidos-lista');
  if (!wrap) return;
  const elegidos = accesosRapidosGuardados();
  wrap.innerHTML = Object.keys(TABS_INFO).map(id => {
    const info = TABS_INFO[id];
    const marcado = elegidos.includes(id);
    return `<div class="prod-row" style="cursor:pointer;" onclick="toggleAccesoRapido('${id}')">
      <div class="prod-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${info.icono}</svg></div>
      <div class="prod-name" style="flex:1;">${info.label}</div>
      <div style="width:24px; height:24px; border-radius:7px; border:1.5px solid ${marcado ? 'var(--orange-dark)' : 'var(--border)'}; background:${marcado ? 'var(--orange-dark)' : 'transparent'}; color:#fff; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:14px;">${marcado ? '✓' : ''}</div>
    </div>`;
  }).join('');
}


function irATab(name) {
  if (esModoRepartidor() && !TABS_REPARTIDOR.includes(name)) name = 'pedidos';
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
  document.getElementById('tab-' + name).classList.add('active');
  document.querySelectorAll('.drawer-item').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  closeDrawer();
  renderBottomNav();
  // Flecha "‹ Más" para volver desde las secciones secundarias
  const secundarias = ['caja', 'stock', 'productos', 'precios', 'debe', 'debo', 'clientes', 'config'];
  const back = document.getElementById('backBar');
  if (back) back.style.display = (!esModoRepartidor() && secundarias.includes(name)) ? 'block' : 'none';
  window.scrollTo(0, 0);

  // Al entrar a la pestaña, refrescar con los datos realmente guardados
  // (descarta cualquier texto escrito pero no guardado).
  if (name === 'inicio') renderInicio();
  else if (name === 'mas') renderMas();
  else if (name === 'precios') renderPrecios();
  else if (name === 'stock') renderStock();
  else if (name === 'productos') renderProductosLista();
  else if (name === 'pedidos') renderPedidos();
  else if (name === 'caja') renderCaja();
  else if (name === 'ventas') {
    renderVentas();
    renderResumen();
  } else if (name === 'remis') renderRemis();
  else if (name === 'debe') renderDebe();
  else if (name === 'debo') renderDebo();
  else if (name === 'vender') renderVender();
  else if (name === 'clientes') {
    renderPremios();
    renderConfigPuntos();
    document.getElementById('clientes-buscar-input').value = '';
    renderListaClientes();
  } else if (name === 'config') {
    renderQuienSoyOpts();
    renderAccesosRapidosLista();
  }
}

/* ================= RENDER ================= */
function renderAll() {
  renderVender();
  renderStock();
  renderPrecios();
  renderVentas();
  renderRemis();
  renderResumen();
}

/* ================= PRODUCTOS (crear / editar / borrar) ================= */
function renderProductosLista() {
  const wrap = document.getElementById('productos-lista');
  if (!wrap) return;
  const ids = productosOrdenados();
  if (ids.length === 0) {
    wrap.innerHTML = '<div class="empty">Todavía no cargaste ningún producto.</div>';
    return;
  }
  wrap.innerHTML = ids.map(id => {
    const p = STATE.productos[id];
    const detalle = p.pricingMode === 'libre' ?
      ('Precio libre por ' + p.unit) :
      ((p.variantes || []).length + ' opción' + ((p.variantes || []).length === 1 ? '' : 'es') + ' de venta');
    return `<div class="product-item">
      <div class="pi-emoji">${p.emoji || '📦'}</div>
      <div style="flex:1;">
        <div class="prod-name">${p.label}</div>
        <div class="unit-tag">${p.unit} · ${detalle}</div>
      </div>
      <div class="pi-actions">
        <button class="btn btn-sm btn-ghost" onclick="abrirProductoForm('${id}')">Editar</button>
      </div>
    </div>`;
  }).join('');
}

function slugify(str) {
  const base = (str || '').toString().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return base || 'producto';
}

const EMOJIS_PRODUCTO = ['🧀', '🥐', '🥪', '🍔', '🍕', '🌭', '🥖', '🍞', '🥟', '🍗', '🍟', '🍩', '🍪', '🧁', '🍰', '🥤', '☕', '🍦', '🥗', '🍫', '📦'];

// Opciones de venta fijas para el modo "Por docena" — no hay que escribir
// nombre ni cantidad a mano, solo tildar cuáles de estas tres usar.
const OPCIONES_DOCENA = [{
    key: 'media',
    label: 'Media docena',
    qty: 0.5,
    checkboxId: 'pf-opt-media'
  },
  {
    key: 'docena',
    label: 'Docena',
    qty: 1,
    checkboxId: 'pf-opt-docena'
  },
  {
    key: 'docenaymedia',
    label: 'Docena y media',
    qty: 1.5,
    checkboxId: 'pf-opt-docenaymedia'
  },
];

let pfEditId = null;
let pfEmojiActual = '📦';
let pfModoActual = 'libre';

function abrirProductoForm(editId) {
  pfEditId = editId || null;
  const grid = document.getElementById('pf-emoji-grid');
  grid.innerHTML = EMOJIS_PRODUCTO.map(e => `<div class="emoji-opt" data-e="${e}" onclick="seleccionarEmojiForm('${e}')">${e}</div>`).join('');

  document.getElementById('producto-form-title').textContent = editId ? 'Editar producto' : 'Nuevo producto';
  document.getElementById('pf-eliminar-btn').style.display = editId ? 'block' : 'none';

  if (editId && STATE.productos[editId]) {
    const p = STATE.productos[editId];
    document.getElementById('pf-nombre').value = p.label || '';
    pfEmojiActual = p.emoji || '📦';
    pfModoActual = p.pricingMode || 'libre';
    OPCIONES_DOCENA.forEach(o => {
      const yaEstaba = (p.variantes || []).some(v => v.key === o.key);
      document.getElementById(o.checkboxId).checked = pfModoActual === 'variantes' ? yaEstaba : true;
    });
  } else {
    document.getElementById('pf-nombre').value = '';
    pfEmojiActual = '📦';
    pfModoActual = 'libre';
    OPCIONES_DOCENA.forEach(o => {
      document.getElementById(o.checkboxId).checked = true;
    });
  }
  seleccionarEmojiForm(pfEmojiActual);
  seleccionarModoPrecio(pfModoActual);
  mostrarOverlay('overlay-producto-form');
}

function seleccionarEmojiForm(e) {
  pfEmojiActual = e;
  document.querySelectorAll('#pf-emoji-grid .emoji-opt').forEach(el => {
    el.classList.toggle('active', el.dataset.e === e);
  });
}

function seleccionarModoPrecio(modo) {
  pfModoActual = modo;
  document.getElementById('pf-modo-libre').classList.toggle('active', modo === 'libre');
  document.getElementById('pf-modo-variantes').classList.toggle('active', modo === 'variantes');
  document.getElementById('pf-variantes-wrap').style.display = modo === 'variantes' ? 'block' : 'none';
}

async function guardarProducto(id, def) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return false;
  }
  try {
    await db.collection('doldichipa_productos').doc(id).set(def, {
      merge: true
    });
    return true;
  } catch (e) {
    showToast('No se pudo guardar el producto');
    return false;
  }
}

async function guardarProductoForm() {
  const nombre = document.getElementById('pf-nombre').value.trim();
  if (!nombre) {
    showToast('Ponele un nombre al producto');
    return;
  }

  let variantes = [];
  if (pfModoActual === 'variantes') {
    variantes = OPCIONES_DOCENA.filter(o => document.getElementById(o.checkboxId).checked)
      .map(o => ({
        key: o.key,
        label: o.label,
        qty: o.qty
      }));
    if (variantes.length === 0) {
      showToast('Tildá al menos una opción de venta (media docena, docena, etc.)');
      return;
    }
  }

  let id = pfEditId;
  if (!id) {
    const base = slugify(nombre);
    id = base;
    let i = 2;
    while (STATE.productos[id]) {
      id = base + '_' + i;
      i++;
    }
  }

  const def = {
    label: nombre,
    emoji: pfEmojiActual,
    unit: pfModoActual === 'variantes' ? 'docenas' : 'unidades',
    pricingMode: pfModoActual,
    variantes,
    packSize: null,
    packLabel: null,
    orden: (STATE.productos[id] && STATE.productos[id].orden != null) ? STATE.productos[id].orden : Object.keys(STATE.productos).length
  };

  cerrarModal('overlay-producto-form');
  showToastExito('Producto guardado');
  const ok = await guardarProducto(id, def);
  if (!ok) showToast('⚠️ El producto no llegó a guardarse en la nube, revisalo');
}

function confirmarEliminarProducto() {
  if (!pfEditId) return;
  const p = STATE.productos[pfEditId];
  const nombre = p ? p.label : pfEditId;
  confirmarAccion(
    'Eliminar ' + nombre,
    'El stock y las ventas ya registradas no se borran, pero el producto va a dejar de aparecer para vender.',
    () => eliminarProductoUI(pfEditId)
  );
}

async function eliminarProductoUI(id) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }
  try {
    await db.collection('doldichipa_productos').doc(id).delete();
    cerrarModal('overlay-producto-form');
    showToastExito('Producto eliminado');
  } catch (e) {
    showToast('No se pudo eliminar el producto');
  }
}


function renderVender() {
  // La pestaña Vender ya no muestra resumen de stock (se sacó a pedido).
}

function precioFor(prod, optKey) {
  const pr = STATE.precios[prod];
  const p = STATE.productos[prod];
  if (!pr || !p) return 0;
  if (p.pricingMode === 'libre') return pr.unidad || 0;
  return pr[optKey] || 0;
}

function productosOrdenados() {
  return Object.keys(STATE.productos).sort((a, b) => (STATE.productos[a].orden || 0) - (STATE.productos[b].orden || 0));
}

function renderStock() {
  const wrap = document.getElementById('stock-card');
  const ids = productosOrdenados();
  const on = !!STATE.controlStock;
  let html = `<label class="switch-row">
    <div style="flex:1;">
      <div class="prod-name">Controlar el stock</div>
      <div class="muted" style="margin:2px 0 0; font-size:12.5px;">${on ? 'Encendido: no deja vender si falta stock y lo descuenta en cada venta.' : 'Apagado: se vende sin límite y el stock no se descuenta.'}</div>
    </div>
    <input type="checkbox" class="switch" ${on ? 'checked' : ''} onchange="setControlStock(this.checked)" aria-label="Controlar el stock">
  </label>
  <div class="${on ? '' : 'stock-apagado'}"><h2>Disponible ahora</h2><p class="muted" style="margin-top:-6px;">Tocá un producto para corregir la cantidad.</p>`;
  if (ids.length === 0) html += '<div class="empty">Todavía no cargaste productos. Andá a la pestaña Productos.</div>';
  ids.forEach(prod => {
    const p = STATE.productos[prod];
    const val = STATE.stock[prod] || 0;
    const low = p.packSize ? val < 1 : val < 3;
    html += `<div class="prod-row" style="cursor:pointer;" onclick="abrirEditarStock('${prod}')">
      <div class="prod-icon">${prodIconHtml(prod)}</div>
      <div style="flex:1;"><div class="prod-name">${p.label}</div><div class="unit-tag">${p.unit}</div></div>
      <div class="stock-num ${low?'low':''}">${fmtNumCorto(val)}</div>
      <svg class="chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6l6 6-6 6"/></svg>
    </div>`;
  });
  wrap.innerHTML = html + '</div>';
}

async function setControlStock(valor) {
  STATE.controlStock = !!valor;
  renderStock();
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }
  try {
    await db.collection('doldichipa').doc('ajustes').set({ controlStock: !!valor }, { merge: true });
    showToastExito(valor ? 'Stock controlado' : 'Sin control de stock: se vende sin límite');
  } catch (e) {
    showToast('No se pudo guardar el ajuste, probá de nuevo');
  }
}

function renderPrecios() {
  const wrap = document.getElementById('precios-productos');
  if (!wrap) return;
  const pr = STATE.precios;
  const ids = productosOrdenados();
  wrap.innerHTML = ids.map(prod => {
    const p = STATE.productos[prod];
    const accId = 'acc-precio-' + prod;
    let rows;
    if (p.pricingMode === 'libre') {
      rows = `<div class="row-input"><label>Precio por ${p.unit}</label>
        <div><span class="prefix">$</span><input type="text" inputmode="numeric" id="p-${prod}-unidad" autocomplete="off" oninput="formatMiles(this)"></div>
      </div>`;
    } else {
      rows = (p.variantes || []).map(v => `<div class="row-input"><label>${v.label}</label>
        <div><span class="prefix">$</span><input type="text" inputmode="numeric" id="p-${prod}-${v.key}" autocomplete="off" oninput="formatMiles(this)"></div>
      </div>`).join('');
      rows += `<div class="row-input"><label>Unidad suelta (opcional)</label>
        <div><span class="prefix">$</span><input type="text" inputmode="numeric" id="p-${prod}-suelta" autocomplete="off" oninput="formatMiles(this)"></div>
      </div>`;
    }
    return `<div class="acc-item">
      <button class="acc-header" data-target="${accId}" data-group="precios" onclick="toggleAccordion('${accId}','precios')">
        <span class="h2-icon">${prodIconHtml(prod, 18)}</span>
        <span style="flex:1; text-align:left;">${p.label}</span>
        <svg class="acc-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>
      </button>
      <div class="acc-body" id="${accId}" data-group="precios">${rows}</div>
    </div>`;
  }).join('');

  ids.forEach(prod => {
    const p = STATE.productos[prod];
    const precProd = pr[prod] || {};
    if (p.pricingMode === 'libre') {
      const el = document.getElementById('p-' + prod + '-unidad');
      if (el) el.value = precProd.unidad ? precProd.unidad.toLocaleString('es-AR') : '';
    } else {
      (p.variantes || []).forEach(v => {
        const el = document.getElementById('p-' + prod + '-' + v.key);
        if (el) el.value = precProd[v.key] ? precProd[v.key].toLocaleString('es-AR') : '';
      });
      const elSuelta = document.getElementById('p-' + prod + '-suelta');
      if (elSuelta) elSuelta.value = precProd.suelta ? precProd.suelta.toLocaleString('es-AR') : '';
    }
  });
  const envio = pr.envio || {};
  document.getElementById('p-envio-cerca').value = envio.cerca ? envio.cerca.toLocaleString('es-AR') : '';
  document.getElementById('p-envio-lejos').value = envio.lejos ? envio.lejos.toLocaleString('es-AR') : '';
  document.getElementById('p-envio-cerca').style.borderColor = 'var(--border)';
  document.getElementById('p-envio-lejos').style.borderColor = 'var(--border)';
}

async function guardarPrecios() {
  const campos = [];
  productosOrdenados().forEach(prod => {
    const p = STATE.productos[prod];
    if (p.pricingMode === 'libre') {
      campos.push({
        id: 'p-' + prod + '-unidad',
        prod,
        key: 'unidad'
      });
    } else {
      (p.variantes || []).forEach(v => campos.push({
        id: 'p-' + prod + '-' + v.key,
        prod,
        key: v.key
      }));
      campos.push({
        id: 'p-' + prod + '-suelta',
        prod,
        key: 'suelta',
        opcional: true
      });
    }
  });
  campos.push({
    id: 'p-envio-cerca',
    prod: 'envio',
    key: 'cerca'
  });
  campos.push({
    id: 'p-envio-lejos',
    prod: 'envio',
    key: 'lejos'
  });

  let faltantes = 0;
  campos.forEach(c => {
    const el = document.getElementById(c.id);
    if (!el) return;
    const val = parseMiles(el.value);
    if (!STATE.precios[c.prod]) STATE.precios[c.prod] = {};
    STATE.precios[c.prod][c.key] = val;
    if (val <= 0 && !c.opcional) {
      faltantes++;
      el.style.borderColor = 'var(--red)';
    } else {
      el.style.borderColor = 'var(--border)';
    }
  });

  if (faltantes > 0) showToast('Precios guardados (quedaron ' + faltantes + ' en $0)');
  renderVender();
  renderStock();
  const ok = await savePrecios();
  if (!ok) showToast('⚠️ Los precios no llegaron a guardarse en la nube, revisalos');
}

let periodoVentas = 'mes';
let mesOffsetVentas = 0; // 0 = mes actual, -1 = mes anterior, -2 = dos meses atrás, etc.
let localidadFiltroVentas = 'todas'; // 'todas', 'Tartagal' o 'Mosconi'

function cambiarLocalidadFiltro(valor) {
  localidadFiltroVentas = valor;
  document.querySelectorAll('#tab-ventas .segmented button[data-localidad]').forEach(b => b.classList.toggle('active', b.dataset.localidad === valor));
  renderVentas();
  renderResumen();
}

function fechaReferenciaVentas() {
  if (periodoVentas === 'mes' && mesOffsetVentas !== 0) {
    const d = new Date();
    d.setDate(1); // evita saltos raros de días al cambiar de mes
    d.setMonth(d.getMonth() + mesOffsetVentas);
    return d.getTime();
  }
  return Date.now();
}

function moverMesVentas(delta) {
  const nuevoOffset = mesOffsetVentas + delta;
  if (nuevoOffset > 0) return; // no se puede ir "al futuro"
  mesOffsetVentas = nuevoOffset;
  renderVentas();
  renderResumen();
}

// Todo lo que no sea "la Ganancia" queda escondido atrás de este botón,
// para que la pantalla de Ventas no abrume con números.
// "Evolución" arranca cerrada del todo (ni siquiera se ven los días) y se
// despliega recién al tocarla.
// Agrupa ventas por pedido: si un cliente compró varias cosas en el mismo
// pedido (ej: chipá + factura), aparecen juntas en una sola fila, no una
// fila por cada producto. La reusan tanto el buscador como el acordeón
// de "Evolución".
function agruparVentasPorPedido(list) {
  const subgrupos = [];
  const porPedido = {};
  list.forEach(v => {
    const clave = v.pedidoId || ('sola_' + v.id);
    if (!porPedido[clave]) {
      porPedido[clave] = {
        ids: [],
        items: [],
        monto: 0,
        ts: v.ts,
        pedidoId: v.pedidoId || null
      };
      subgrupos.push(porPedido[clave]);
    }
    porPedido[clave].ids.push(v.id);
    porPedido[clave].items.push(v);
    porPedido[clave].monto += v.monto;
    if (v.ts > porPedido[clave].ts) porPedido[clave].ts = v.ts;
  });
  return subgrupos;
}

// Convierte subgrupos (de agruparVentasPorPedido) en las filas visuales
// de venta (ícono, nombre, hora, monto, botón de borrar).
function renderFilasVentas(subgrupos, opts) {
  opts = opts || {};
  return subgrupos.map(sg => {
    const hora = new Date(sg.ts).toLocaleTimeString('es-AR', {
      hour: '2-digit',
      minute: '2-digit'
    });
    const fechaTxt = opts.mostrarFecha ? (new Date(sg.ts).toLocaleDateString('es-AR', {
      day: '2-digit',
      month: '2-digit'
    }) + ' · ') : '';
    const pedidoVinculado = sg.pedidoId ? STATE.pedidos.find(p => p.id === sg.pedidoId) : null;
    const clienteTxt = (pedidoVinculado && pedidoVinculado.cliente && pedidoVinculado.cliente.toLowerCase() !== 'sin nombre') ? (pedidoVinculado.cliente + ' · ') : '';
    const envioItem = sg.items.find(i => i.envio);
    const envioTxt = envioItem ? (envioItem.envio === 'cerca' ? ' + envío cerca' : ' + envío lejos') : '';
    const nombresTxt = sg.items.map(i => {
      const nombreProd = STATE.productos[i.prod] ? STATE.productos[i.prod].label : i.prod;
      return i.qtyLabel ? (i.qtyLabel + ' de ' + nombreProd) : nombreProd;
    }).join(', ');
    // Un solo ícono representativo (el del primer producto del grupo).
    const iconoProd = sg.items[0].prod;
    const idsJson = JSON.stringify(sg.ids).replace(/"/g, '&quot;');
    const debeTag = sg.items[0].pagado === false ?
      `<button class="qty-pill" style="background:var(--red); color:#fff; border:none; margin-left:6px;" onclick='pagarVentaUI(${idsJson}, ${sg.monto}, ${JSON.stringify(clienteTxt.replace(/ · $/, '') || 'el cliente').replace(/"/g, '&quot;').replace(/'/g, '&#39;')})' title="Tocá para marcar como pagado">Debe</button>` : '';
    const localidadTag = sg.items[0].localidad ?
      `<span class="qty-pill" style="background:var(--orange-soft); color:var(--orange-dark); margin-left:6px;">${sg.items[0].localidad}</span>` : '';
    return `<div class="venta-item">
      <div class="prod-icon" style="width:30px; height:30px; border-radius:8px;">${prodIconHtml(iconoProd,15)}</div>
      <div style="flex:1;"><div class="p">${nombresTxt}${envioTxt}${debeTag}${localidadTag}</div><div class="t">${clienteTxt}${fechaTxt}${hora}</div></div>
      <div class="m">${fmtMoney(sg.monto)}</div>
      <button class="btn btn-sm btn-ghost" style="padding:6px 10px; margin-left:8px;" onclick='eliminarGrupoVentaUI(${idsJson})'>✕</button>
    </div>`;
  }).join('');
}

function renderVentas() {
  // El resumen "por producto" muestra el período actual elegido arriba
  // (Día = hoy, Semana = esta semana, Mes = este mes).
  const rangoActual = claveYEtiquetaPeriodo(fechaReferenciaVentas(), periodoVentas);
  let list = STATE.ventas.filter(v => v.ts >= rangoActual.inicio && v.ts < rangoActual.fin && (localidadFiltroVentas === 'todas' || v.localidad === localidadFiltroVentas));
  const resumen = document.getElementById('ventas-resumen');
  // Solo los productos que se vendieron en el período, del que más vendió al que menos.
  const filas = productosOrdenados().map(prod => {
    const delProd = list.filter(v => v.prod === prod);
    return { prod, sumQty: delProd.reduce((s, v) => s + (v.qty || 0), 0), sumMonto: delProd.reduce((s, v) => s + v.monto, 0) };
  }).filter(f => f.sumMonto > 0).sort((a, b) => b.sumMonto - a.sumMonto);
  const maximo = filas.length ? filas[0].sumMonto : 1;
  resumen.innerHTML = filas.length ? filas.map(f => {
    const p = STATE.productos[f.prod];
    return `<div class="venta-prod">
      <div class="vp-top">
        <div class="prod-icon">${prodIconHtml(f.prod)}</div>
        <div style="flex:1;">
          <div class="prod-name">${p.label}</div>
          ${f.sumQty > 0 ? `<span class="qty-pill">${fmtCantidad(f.prod, f.sumQty)}</span>` : ''}
        </div>
        <div class="stock-num">${fmtMoney(f.sumMonto)}</div>
      </div>
      <div class="gp-bar"><i style="width:${Math.max(f.sumMonto / maximo * 100, 3)}%; background:var(--orange);"></i></div>
    </div>`;
  }).join('') : '<div class="empty">Todavía no hay ventas en este período.</div>';

  renderGraficoVentas(list, rangoActual);
}

// Barras de lo vendido: una por día de la semana (en Semana) o por día del
// mes (en Mes). En Día no hace falta: es un solo día.
function renderGraficoVentas(list, rango) {
  const card = document.getElementById('ventas-grafico');
  if (!card) return;
  const titulo = card.previousElementSibling;
  if (periodoVentas === 'dia') {
    card.style.display = 'none';
    if (titulo) titulo.style.display = 'none';
    return;
  }
  card.style.display = '';
  if (titulo) titulo.style.display = '';
  const DIA = 24 * 60 * 60 * 1000;
  const dias = Math.round((rango.fin - rango.inicio) / DIA);
  const totales = new Array(dias).fill(0);
  list.forEach(v => {
    const i = Math.floor((v.ts - rango.inicio) / DIA);
    if (i >= 0 && i < dias) totales[i] += v.monto;
  });
  const max = Math.max.apply(null, totales);
  if (max <= 0) {
    card.innerHTML = '<div class="empty">Todavía no hay ventas en este período.</div>';
    return;
  }
  const nombres = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  const iMejor = totales.indexOf(max);
  const barras = totales.map((t, i) => {
    const fecha = new Date(rango.inicio + i * DIA);
    const etiqueta = periodoVentas === 'semana' ? nombres[i] : (i === 0 || (i + 1) % 5 === 0 ? String(fecha.getDate()) : '');
    return `<div class="vg-col"><i class="${i === iMejor ? 'mejor' : ''}" style="height:${t > 0 ? Math.max(t / max * 100, 4) : 0}%;"></i><span>${etiqueta}</span></div>`;
  }).join('');
  const f = new Date(rango.inicio + iMejor * DIA);
  const nombreMejor = f.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'short' }).replace('.', '');
  card.innerHTML = `<div class="vg-barras ${periodoVentas === 'mes' ? 'fino' : ''}">${barras}</div>
    <div class="vg-mejor">🏆 Mejor día: <b>${nombreMejor.charAt(0).toUpperCase() + nombreMejor.slice(1)}</b> · ${fmtMoney(max)}</div>`;
}

function eliminarVentaUI(id) {
  const venta = STATE.ventas.find(v => v.id === id);
  if (!venta) return;
  const nombreProd = STATE.productos[venta.prod] ? STATE.productos[venta.prod].label : venta.prod;
  confirmarAccion(
    'Eliminar venta de ' + nombreProd,
    'Se devuelve el stock vendido y se descuenta ' + fmtMoney(venta.monto) + ' de la caja. No se puede deshacer.',
    () => eliminarVentaConfirmada(id)
  );
}

// Igual que eliminarVentaUI, pero para cuando un pedido tuvo varios productos
// juntos (ej: chipá + factura) — se borran todos a la vez, no uno por uno.
function eliminarGrupoVentaUI(ids) {
  if (!ids || ids.length === 0) return;
  if (ids.length === 1) {
    eliminarVentaUI(ids[0]);
    return;
  }
  const ventas = ids.map(id => STATE.ventas.find(v => v.id === id)).filter(Boolean);
  const totalGrupo = ventas.reduce((s, v) => s + v.monto, 0);
  confirmarAccion(
    'Eliminar este pedido (' + ventas.length + ' productos)',
    'Se devuelve el stock vendido y se descuenta ' + fmtMoney(totalGrupo) + ' de la caja. No se puede deshacer.',
    () => eliminarGrupoVentaConfirmado(ids)
  );
}

async function eliminarGrupoVentaConfirmado(ids) {
  if (!navigator.onLine) { showToast("Necesitás conexión para esta operación."); return; }
  for (const id of ids) {
    await eliminarVentaConfirmada(id, {
      silencioso: true
    });
  }
  showToastExito('Pedido eliminado del historial');
  renderVentas();
  renderStock();
  renderCaja();
  renderResumen();
  renderPedidos();
}

async function eliminarVentaConfirmada(id, opts) {
  if (!navigator.onLine) { showToast("Necesitás conexión para esta operación."); return; }
  const venta = STATE.ventas.find(v => v.id === id);
  if (!venta) return;
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }
  try {
    // Una venta "Debe" sin cobrar nunca sumó a la caja, así que no hay nada que restarle.
    const devolverStock = venta.stockDescontado ?? STATE.controlStock;
    if (devolverStock) STATE.stock[venta.prod] = (STATE.stock[venta.prod] || 0) + (venta.qty || 0);
    if (venta.pagado !== false) STATE.caja.total = (STATE.caja.total || 0) - (venta.monto || 0);
    const promesas = [
      db.collection('doldichipa_ventas').doc(id).delete(),
      ...(devolverStock ? [saveStock()] : []),
      ...(venta.pagado !== false ? [saveCaja(-(venta.monto || 0))] : [])
    ];
    // Si esta era la última venta de ese pedido, también se saca de "Completados hoy"
    if (venta.pedidoId) {
      const quedanOtras = STATE.ventas.some(v => v.id !== id && v.pedidoId === venta.pedidoId);
      if (!quedanOtras) {
        promesas.push(db.collection('doldichipa_pedidos').doc(venta.pedidoId).delete().catch(() => {}));
      }
    }
    await Promise.all(promesas);
    STATE.ventas = STATE.ventas.filter(v => v.id !== id);
    if (!(opts && opts.silencioso)) showToastExito('Venta eliminada');
  } catch (e) {
    if (!(opts && opts.silencioso)) showToast('No se pudo eliminar la venta');
  }
  if (!(opts && opts.silencioso)) {
    renderVentas();
    renderStock();
    renderCaja();
    renderResumen();
    renderPedidos();
  }
}

/* ================= FILTRO POR RANGO (compartido) ================= */
function filtrarPorRango(list, rango) {
  const now = Date.now();
  if (rango === 'hoy') {
    const startToday = new Date();
    startToday.setHours(0, 0, 0, 0);
    return list.filter(v => v.ts >= startToday.getTime());
  } else if (rango === 'semana') {
    return list.filter(v => v.ts >= now - 7 * 24 * 60 * 60 * 1000);
  }
  return list;
}

/* ================= REMIS (Gastos) ================= */
let periodoGastos = 'mes';
let mesOffsetGastos = 0; // 0 = mes actual, -1 = mes anterior, etc. (independiente del de Ventas)

function fechaReferenciaGastos() {
  if (periodoGastos === 'mes' && mesOffsetGastos !== 0) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() + mesOffsetGastos);
    return d.getTime();
  }
  return Date.now();
}

function moverMesGastos(delta) {
  const nuevoOffset = mesOffsetGastos + delta;
  if (nuevoOffset > 0) return;
  mesOffsetGastos = nuevoOffset;
  renderRemis();
}

function renderRemis() {
  const rango = claveYEtiquetaPeriodo(fechaReferenciaGastos(), periodoGastos);
  const list = STATE.remis.filter(m => m.ts >= rango.inicio && m.ts < rango.fin).sort((a, b) => b.ts - a.ts);

  const fechaRef = new Date(fechaReferenciaGastos());
  const nombrePeriodo = periodoGastos === 'dia' ? 'hoy' : periodoGastos === 'semana' ? 'esta semana' : (mesOffsetGastos === 0 ? 'este mes' : fechaRef.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' }));
  const labelEl = document.getElementById('remis-neto-label');
  if (labelEl) labelEl.textContent = 'Total gastado ' + nombrePeriodo;

  const navLabelEl = document.getElementById('gastos-mes-navegador-label');
  const navSiguienteEl = document.getElementById('gastos-mes-navegador-siguiente');
  if (navLabelEl) {
    const nombreMesNav = fechaRef.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
    navLabelEl.textContent = nombreMesNav.charAt(0).toUpperCase() + nombreMesNav.slice(1);
  }
  if (navSiguienteEl) navSiguienteEl.style.opacity = (mesOffsetGastos === 0) ? '0.3' : '1';

  // Los movimientos viejos (de cuando esta sección era "Remis") no tienen
  // categoría cargada; se agrupan aparte para no perderlos ni mezclarlos
  // con los nuevos gastos de Insumos/Personal.
  const esInsumos = m => m.categoria === 'insumos';
  const esPersonal = m => m.categoria === 'personal';
  const esViejo = m => !m.categoria;

  // Delivery ya no existe como categoría: lo viejo se cuenta dentro de Producción.
  const listaInsumos = list.filter(m => esInsumos(m) || m.categoria === 'delivery');
  const listaPersonal = list.filter(esPersonal);
  const listaViejo = list.filter(esViejo);

  const totalInsumos = listaInsumos.reduce((s, m) => s + m.monto, 0);
  const totalPersonal = listaPersonal.reduce((s, m) => s + m.monto, 0);
  const totalViejo = listaViejo.reduce((s, m) => s + (m.tipo === 'ingreso' ? -m.monto : m.monto), 0);
  const totalGastado = totalInsumos + totalPersonal + totalViejo;

  document.getElementById('remis-neto').textContent = fmtMoney(totalGastado);

  const base = totalInsumos + totalPersonal;
  const pIns = base > 0 ? totalInsumos / base * 100 : 0;
  const fondoDona = base > 0 ? `conic-gradient(#f19f17 0 ${pIns}%, #8e5bd0 ${pIns}% 100%)` : 'var(--border)';
  const pctTxt = v => (base > 0 ? Math.round(v / base * 100) : 0) + '%';
  document.getElementById('gastos-resumen').innerHTML = `<div class="don">
    <div class="dona" style="background:${fondoDona};"><i></i></div>
    <div class="leyenda">
      <div><span><span class="pto" style="background:#f19f17;"></span>Producción</span><b>${fmtMoney(totalInsumos)} · ${pctTxt(totalInsumos)}</b></div>
      <div><span><span class="pto" style="background:#8e5bd0;"></span>Personal</span><b>${fmtMoney(totalPersonal)} · ${pctTxt(totalPersonal)}</b></div>
    </div></div>`;

  const filaHoraTexto = m => {
    const d = new Date(m.ts);
    return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  };

  const renderLista = (arr, opts) => {
    if (arr.length === 0) return '<div class="empty">Todavía no hay movimientos acá.</div>';
    return arr.map(m => {
      const esIngresoViejo = m.tipo === 'ingreso';
      const signo = esIngresoViejo ? '+' : '−';
      const color = esIngresoViejo ? 'var(--green)' : 'var(--red)';
      const label = m.concepto ? m.concepto : (esIngresoViejo ? 'Ingreso' : 'Gasto');
      return `<div class="venta-item">
        <div><div class="p">${label}</div><div class="t">${filaHoraTexto(m)}</div></div>
        <div class="m" style="color:${color};">${signo} ${fmtMoney(m.monto)}</div>
        <button class="btn btn-sm btn-ghost" style="padding:6px 10px; margin-left:8px;" onclick="eliminarRemisUI('${m.id}')">✕</button>
      </div>`;
    }).join('');
  };

  const renderListaViejo = arr => {
    if (arr.length === 0) return '<div class="empty">Todavía no hay movimientos acá.</div>';
    return arr.map(m => {
      const esIngresoViejo = m.tipo === 'ingreso';
      const signo = esIngresoViejo ? '+' : '−';
      const color = esIngresoViejo ? 'var(--green)' : 'var(--red)';
      const label = m.concepto ? m.concepto : (esIngresoViejo ? 'Ingreso' : 'Gasto');
      // Los ingresos viejos (plata que entraba de los viajes de remis) no
      // son ni insumos ni personal, así que no se pueden reclasificar; solo
      // se pueden mover los que eran "gasto".
      const botonesReclasificar = esIngresoViejo ? '' : `
        <button class="btn btn-sm btn-rust" style="padding:5px 8px; font-size:11px; margin-left:6px;" onclick="reclasificarGastoViejo('${m.id}','insumos')">→ Producción</button>
        <button class="btn btn-sm btn-gold" style="padding:5px 8px; font-size:11px; margin-left:4px;" onclick="reclasificarGastoViejo('${m.id}','personal')">→ Personal</button>`;
      return `<div class="venta-item" style="flex-wrap:wrap;">
        <div><div class="p">${label}</div><div class="t">${filaHoraTexto(m)}</div></div>
        <div class="m" style="color:${color};">${signo} ${fmtMoney(m.monto)}</div>
        <button class="btn btn-sm btn-ghost" style="padding:6px 10px; margin-left:8px;" onclick="eliminarRemisSoloHistorialUI('${m.id}')">✕</button>
        ${botonesReclasificar ? `<div style="width:100%; margin-top:6px; display:flex; justify-content:flex-end;">${botonesReclasificar}</div>` : ''}
      </div>`;
    }).join('');
  };

  const seccion = (titulo, total, arr, categoria) => `<div class="gasto-seccion"><span>${titulo}</span><b>${fmtMoney(total)}</b></div>` + renderPorConcepto(arr, categoria);
  document.getElementById('remis-lista-insumos').innerHTML = seccion('Producción', totalInsumos, listaInsumos, 'insumos');
  document.getElementById('remis-lista-personal').innerHTML = seccion('Personal', totalPersonal, listaPersonal, 'personal');
}

/* ===== Gastos agrupados por concepto (leche, nafta, etc.) ===== */
// Dos gastos son "el mismo" si el texto coincide sin importar mayúsculas,
// tildes ni espacios de más: "Leche", "leche " y "LECHE" suman juntos.
function normalizarConcepto(txt) {
  return (txt || '').toString().trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}
function capitalizarConcepto(txt) {
  const t = (txt || '').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

let conceptosExpandidos = new Set();
function toggleConceptoGasto(clave) {
  if (conceptosExpandidos.has(clave)) conceptosExpandidos.delete(clave);
  else conceptosExpandidos.add(clave);
  renderRemis();
}

// Cada producto aparece una sola vez con todo lo comprado en el período
// sumado; al tocarlo se ven las compras una por una con su fecha.
function renderPorConcepto(arr, categoria) {
  if (arr.length === 0) return '<div class="empty">Todavía no hay gastos en este período.</div>';
  const fmtFechaHora = ts => new Date(ts).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
  const grupos = {};
  arr.forEach(m => {
    const k = normalizarConcepto(m.concepto) || '(sin concepto)';
    if (!grupos[k]) grupos[k] = { clave: k, items: [] };
    grupos[k].items.push(m);
  });
  const lista = Object.values(grupos).map(g => {
    g.items.sort((a, b) => b.ts - a.ts);
    g.nombre = capitalizarConcepto(g.items[0].concepto) || 'Sin concepto';
    g.total = g.items.reduce((s, m) => s + m.monto, 0);
    return g;
  }).sort((a, b) => b.total - a.total);
  const maximo = lista[0].total || 1;
  const color = categoria === 'insumos' ? '#f19f17' : '#8e5bd0';
  return lista.map(g => {
    const claveUI = categoria + '|' + g.clave;
    const claveEsc = claveUI.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
    const abierto = conceptosExpandidos.has(claveUI);
    const detalle = abierto ? `<div class="gp-det">${g.items.map(m => `<div class="gp-fila">
        <span>${fmtFechaHora(m.ts)}</span><b>${fmtMoney(m.monto)}</b>
        <button onclick="eliminarRemisUI('${m.id}')" aria-label="Borrar">✕</button></div>`).join('')}</div>` : '';
    return `<div class="gasto-prod">
      <div class="gp-top" onclick="toggleConceptoGasto('${claveEsc}')">
        <span><span class="gp-emoji">${g.items[0].emoji || iconoAutoGasto(g.nombre) || (categoria === 'insumos' ? '🛒' : '🛍')}</span>${g.nombre} <small>· ${g.items.length} ${g.items.length === 1 ? 'vez' : 'veces'}</small></span>
        <span>${fmtMoney(g.total)}</span>
      </div>
      <div class="gp-bar"><i style="width:${Math.max(g.total / maximo * 100, 3)}%; background:${color};"></i></div>
      ${detalle}
    </div>`;
  }).join('');
}

function toggleRemisSeccion(cual) {
  const wrap = document.getElementById('remis-' + cual + '-wrap');
  const header = document.getElementById('remis-' + cual + '-header');
  const abierto = wrap.style.display === 'block';
  wrap.style.display = abierto ? 'none' : 'block';
  header.classList.toggle('abierto', !abierto);
}

// Pasa un gasto viejo (de cuando esta sección era "Remis", sin categoría)
// a Insumos o Personal, con un solo toque. No mueve plata de la Caja: ese
// gasto ya estaba descontado desde el día que se cargó, esto solo cambia
// en qué "cajón" se lo cuenta de ahora en más.
async function reclasificarGastoViejo(id, categoria) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }
  try {
    await db.collection('doldichipa_remis').doc(id).update({
      categoria
    });
    showToastExito('Movido a ' + (categoria === 'insumos' ? 'Producción' : 'Personal'));
  } catch (e) {
    showToast('No se pudo mover, probá de nuevo');
  }
}

function eliminarRemisUI(id) {
  const mov = STATE.remis.find(m => m.id === id);
  if (!mov) return;
  const label = mov.concepto ? mov.concepto : (mov.tipo === 'ingreso' ? 'Ingreso' : 'Gasto');
  confirmarAccion(
    'Eliminar movimiento: ' + label,
    'Se ajusta la caja para descontar este movimiento. No se puede deshacer.',
    () => eliminarRemisConfirmado(id)
  );
}

async function eliminarRemisConfirmado(id) {
  if (!navigator.onLine) { showToast("Necesitás conexión para esta operación."); return; }
  const mov = STATE.remis.find(m => m.id === id);
  if (!mov) return;
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }
  try {
    STATE.caja.total = (STATE.caja.total || 0) - (mov.tipo === 'ingreso' ? mov.monto : -mov.monto);
    await Promise.all([
      db.collection('doldichipa_remis').doc(id).delete(),
      saveCaja(-(mov.tipo === 'ingreso' ? mov.monto : -mov.monto))
    ]);
    showToastExito('Movimiento eliminado');
  } catch (e) {
    showToast('No se pudo eliminar el movimiento');
  }
  renderRemis();
  renderCaja();
  renderResumen();
}

// Solo para el "Histórico (Remis)": borra el registro viejo de la lista,
// pero SIN tocar la Caja (esa plata ya estaba contada hace tiempo y no se
// vuelve a mover). Sirve para limpiar la pantalla sin alterar el saldo.
function eliminarRemisSoloHistorialUI(id) {
  const mov = STATE.remis.find(m => m.id === id);
  if (!mov) return;
  const label = mov.concepto ? mov.concepto : (mov.tipo === 'ingreso' ? 'Ingreso' : 'Gasto');
  confirmarAccion(
    'Sacar del historial: ' + label,
    'Esto solo lo saca de la lista. La Caja NO se modifica (esa plata ya estaba contada). No se puede deshacer.',
    () => eliminarRemisSoloHistorialConfirmado(id)
  );
}

async function eliminarRemisSoloHistorialConfirmado(id) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }
  try {
    await db.collection('doldichipa_remis').doc(id).delete();
    showToastExito('Sacado del historial (la Caja no cambió)');
  } catch (e) {
    showToast('No se pudo sacar del historial');
  }
  renderRemis();
}

let remisMovCategoria = 'insumos'; // 'insumos' o 'personal' — ya no se registran ingresos acá

const EMOJIS_GASTO_CATS = {
  "Comida": ["🍅", "🍆", "🍇", "🍈", "🍉", "🍊", "🍋", "🍌", "🍍", "🍎", "🍏", "🍐", "🍑", "🍒", "🍓", "🍔", "🍕", "🍖", "🍗", "🍘", "🍙", "🍚", "🍛", "🍜", "🍝", "🍞", "🍟", "🍠", "🍡", "🍢", "🍣", "🍤", "🍥", "🍦", "🍧", "🍨", "🍩", "🍪", "🍫", "🍬", "🍭", "🍮", "🍯", "🍰", "🍱", "🍲", "🍳", "🍴", "🍵", "🍶", "🍷", "🍸", "🍹", "🍺", "🍻", "🥐", "🥑", "🥒", "🥓", "🥔", "🥕", "🥖", "🥗", "🥘", "🥙", "🥚", "🥛", "🥜", "🥝", "🥞", "🥟", "🥠", "🥡", "🥢", "🥣", "🥤", "🥥", "🥦", "🥧", "🥨", "🥩", "🥪", "🥫", "🥬", "🥭", "🥮", "🥯", "🧀", "🧁", "🧂", "🌭", "🌮", "🌯", "🌰", "🌽", "🌶", "🧇", "🍿", "🎂"],
  "Bebidas y cocina": ["🍼", "☕", "🧃", "🥂", "🥃", "🍾", "🧉", "🧊", "🍽", "🥄", "🔪", "🏺", "🧄", "🧅", "🧆", "🧈"],
  "Compras y casa": ["🛒", "🛍", "📦", "📫", "📮", "🧾", "💳", "💵", "💴", "💶", "💷", "💰", "💸", "🏷", "🎁", "🎀", "🎈", "🎉", "🎊", "🧰", "🧱", "🧲", "🧳", "🧴", "🧵", "🧶", "🧷", "🧸", "🧹", "🧺", "🧻", "🧼", "🧽", "🧿", "🔧", "🔨", "⚒", "🛠", "⛏", "🔩", "⚙", "🗜", "🔗", "⛓", "🔑", "🗝", "🔒", "🔓", "🚪", "🛏", "🛋", "🚿", "🛁", "🚽", "🚰", "🪑", "💡", "🔦", "🕯", "🔌", "🔋", "🔥", "💧", "🧯", "🏠", "🏡", "🏢", "🏬", "🏭", "🏪", "🏫", "🏥", "🏦", "🏨", "⛪", "🕌", "🛕"],
  "Transporte": ["🚀", "🚁", "🚂", "🚃", "🚄", "🚅", "🚆", "🚇", "🚈", "🚉", "🚊", "🚋", "🚌", "🚍", "🚎", "🚏", "🚐", "🚑", "🚒", "🚓", "🚔", "🚕", "🚖", "🚗", "🚘", "🚙", "🚚", "🚛", "🚜", "🚝", "🚞", "🚟", "🚠", "🚡", "🚢", "🚣", "🚤", "🚥", "🚦", "🚧", "🚨", "🚩", "🚫", "🚬", "🏎", "🏍", "🛵", "🚲", "🛴", "🛹", "🛺", "⛽", "🛣", "🛤", "⛴", "🛥", "✈", "🛩", "🛫", "🛬", "🪂", "🛢", "🅿", "🗺", "🧭", "⛵", "🛶"],
  "Ropa y cuidado": ["👕", "👖", "🧣", "🧤", "🧥", "🧦", "👗", "👘", "🥻", "🩱", "🩲", "🩳", "👙", "👚", "👛", "👜", "👝", "🎒", "👞", "👟", "🥾", "🥿", "👠", "👡", "👢", "👑", "👒", "🎩", "🎓", "🧢", "⛑", "👓", "🕶", "🥽", "🥼", "🦺", "💄", "💍", "💎", "💈", "✂", "🪒", "💊", "💉", "🩺", "🩹", "🩸", "🧬", "🦷", "🧖", "🛀", "🛌", "💅", "💇", "🦰", "🦱", "🦲", "🦳"],
  "Ocio y trabajo": ["🎮", "🕹", "🎲", "🎯", "🎳", "🎰", "🧩", "🎨", "🎬", "🎤", "🎧", "🎸", "🎹", "🎺", "🎻", "🥁", "🎷", "📚", "📖", "📕", "📗", "📘", "📙", "📓", "📒", "📝", "✏", "🖊", "🖋", "🖌", "🖍", "📏", "📐", "📌", "📍", "📎", "🖇", "🗂", "📁", "📂", "🗃", "🗄", "🗑", "📱", "📲", "💻", "🖥", "🖨", "⌨", "🖱", "💾", "💿", "📀", "📷", "📸", "📹", "🎥", "📞", "☎", "📟", "📠", "📺", "📻", "🎙", "📡", "🔭", "🔬", "⚽", "🏀", "🏈", "⚾", "🎾", "🏐", "🏉", "🎱", "🏓", "🏸", "🥊", "🥋", "🥅", "⛳", "🏹", "🎣", "🎿", "🏂", "🏋", "🚴", "🏊", "🏆", "🏅", "🎖", "🥇", "🥈", "🥉"],
  "Animales y plantas": ["🐀", "🐁", "🐂", "🐃", "🐄", "🐅", "🐆", "🐇", "🐈", "🐉", "🐊", "🐋", "🐌", "🐍", "🐎", "🐏", "🐐", "🐑", "🐒", "🐓", "🐔", "🐕", "🐖", "🐗", "🐘", "🐙", "🐚", "🐛", "🐜", "🐝", "🐞", "🐟", "🐠", "🐡", "🐢", "🐣", "🐤", "🐥", "🐦", "🐧", "🐨", "🐩", "🐪", "🐫", "🐬", "🐭", "🐮", "🐯", "🐰", "🐱", "🐲", "🐳", "🐴", "🐵", "🐶", "🐷", "🐸", "🐹", "🐺", "🐻", "🐼", "🐽", "🐾", "🦀", "🦁", "🦂", "🦃", "🦄", "🦅", "🦆", "🦇", "🦈", "🦉", "🦊", "🦋", "🦌", "🦍", "🦎", "🦏", "🦐", "🦑", "🦒", "🦓", "🦔", "🦕", "🦖", "🦗", "🦘", "🦙", "🦚", "🦛", "🦜", "🦝", "🦞", "🦟", "🦠", "🦡", "🦢", "🦥", "🦦", "🦧", "🦨", "🦩", "🦪", "🦮", "🌱", "🌿", "☘", "🍀", "🌸", "🌹", "🌺", "🌻", "🌼", "🌷", "🌲", "🌳", "🌴", "🌵", "🌾", "🍁", "🍂", "🍃", "🍄", "💐", "🌈", "☀", "🌙", "⭐", "🌟", "⚡", "❄", "☔", "🌊"],
  "Símbolos": ["✅", "❌", "⭕", "❗", "❓", "💯", "🔴", "🟠", "🟡", "🟢", "🔵", "🟣", "⚫", "⚪", "🟤", "❤", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "⏰", "⌛", "⏳", "📅", "📆", "🗓", "📈", "📉", "📊", "🔔", "🔕", "⚠", "♻", "🆓", "🆕", "🆗"]
};
const EMOJIS_GASTO_NOMBRES = {"🍅": "tomate", "🍆": "berenjena", "🍇": "uvas", "🍈": "melón", "🍉": "sandía", "🍊": "mandarina", "🍋": "limón", "🍌": "plátano", "🍍": "piña", "🍎": "manzana roja", "🍏": "manzana verde", "🍐": "pera", "🍑": "melocotón", "🍒": "cerezas", "🍓": "fresa", "🍔": "hamburguesa hamburguesa comida", "🍕": "pizza pizza", "🍖": "carne con hueso", "🍗": "muslo de pollo pollo", "🍘": "galleta de arroz", "🍙": "bola de arroz", "🍚": "arroz cocido", "🍛": "arroz con curry", "🍜": "tazón de fideos", "🍝": "espagueti", "🍞": "pan de molde pan", "🍟": "patatas fritas", "🍠": "patata asada", "🍡": "dango", "🍢": "brocheta", "🍣": "sushi", "🍤": "gamba frita", "🍥": "pastel de pescado japonés", "🍦": "cucurucho de helado helado", "🍧": "granizado hawaiano", "🍨": "helado", "🍩": "dónut", "🍪": "galleta galletita", "🍫": "tableta de chocolate chocolate", "🍬": "caramelo azucar caramelo dulce", "🍭": "piruleta", "🍮": "flan", "🍯": "tarro de miel miel", "🍰": "trozo de tarta torta", "🍱": "caja de bento", "🍲": "olla de comida", "🍳": "cocinar", "🍴": "tenedor y cuchillo", "🍵": "tazón de té", "🍶": "sake", "🍷": "copa de vino", "🍸": "copa de cóctel", "🍹": "bebida tropical", "🍺": "jarra de cerveza", "🍻": "jarras de cerveza brindando", "🥐": "cruasán factura medialuna", "🥑": "aguacate", "🥒": "pepino", "🥓": "beicon", "🥔": "patata papa", "🥕": "zanahoria", "🥖": "baguete pan baguette", "🥗": "ensalada", "🥘": "paella", "🥙": "pan relleno", "🥚": "huevo huevo", "🥛": "vaso de leche leche", "🥜": "cacahuetes", "🥝": "kiwi", "🥞": "tortitas", "🥟": "dumpling", "🥠": "galleta de la fortuna", "🥡": "caja para llevar", "🥢": "palillos", "🥣": "cuenco con cuchara", "🥤": "vaso con pajita", "🥥": "coco", "🥦": "brócoli", "🥧": "pastel", "🥨": "bretzel", "🥩": "corte de carne carne", "🥪": "sándwich", "🥫": "comida enlatada", "🥬": "verdura de hoja verde", "🥭": "mango", "🥮": "pastel de luna", "🥯": "bagel", "🧀": "cuña de queso queso", "🧁": "magdalena", "🧂": "sal sal", "🌭": "perrito caliente", "🌮": "taco", "🌯": "burrito", "🌰": "castaña", "🌽": "espiga de maíz", "🌶": "chile picante", "🧇": "gofre", "🍿": "palomitas", "🎂": "tarta de cumpleaños torta cumpleaños", "🍼": "biberón", "☕": "bebida caliente cafe", "🧃": "tetrabrik", "🥂": "copas brindando", "🥃": "vaso de whisky", "🍾": "botella descorchada", "🧉": "mate", "🧊": "cubito de hielo", "🍽": "cuchillo y tenedor con un plato", "🥄": "cuchara", "🔪": "cuchillo de cocina", "🏺": "ánfora", "🧄": "ajo", "🧅": "cebolla cebolla", "🧆": "falafel", "🧈": "mantequilla manteca", "🛒": "carrito de la compra supermercado compras super changuito", "🛍": "bolsas de compras bolsas compras", "📦": "paquete caja paquete insumos envase", "📫": "buzón cerrado con la bandera levantada", "📮": "buzón", "🧾": "recibo boleta factura ticket recibo", "💳": "tarjeta de crédito tarjeta", "💵": "billete de dólar plata efectivo billete", "💴": "billete de yen", "💶": "billete de euro", "💷": "billete de libra", "💰": "bolsa de dinero", "💸": "billete con alas", "🏷": "etiqueta", "🎁": "regalo regalo", "🎀": "lazo", "🎈": "globo", "🎉": "cañón de confeti", "🎊": "bola de confeti", "🧰": "caja de herramientas", "🧱": "ladrillo", "🧲": "imán", "🧳": "equipaje", "🧴": "bote de crema detergente limpieza crema", "🧵": "hilo", "🧶": "ovillo", "🧷": "imperdible", "🧸": "osito de peluche", "🧹": "escoba", "🧺": "cesta", "🧻": "rollo de papel papel higienico rollo", "🧼": "jabón jabon", "🧽": "esponja", "🧿": "ojo turco", "🔧": "llave inglesa llave arreglo mecanico", "🔨": "martillo", "⚒": "martillo y pico", "🛠": "martillo y llave inglesa herramientas arreglo", "⛏": "pico", "🔩": "tornillo y tuerca", "⚙": "engranaje", "🗜": "tornillo de banco", "🔗": "eslabón", "⛓": "cadenas", "🔑": "llave", "🗝": "llave antigua", "🔒": "candado cerrado", "🔓": "candado abierto", "🚪": "puerta", "🛏": "cama", "🛋": "sofá y lámpara", "🚿": "ducha", "🛁": "bañera", "🚽": "inodoro", "🚰": "agua potable", "🪑": "silla", "💡": "bombilla luz electricidad", "🔦": "linterna", "🕯": "vela", "🔌": "enchufe eléctrico", "🔋": "pila", "🔥": "fuego gas", "💧": "gota agua", "🧯": "extintor", "🏠": "casa casa alquiler", "🏡": "casa con jardín", "🏢": "edificio de oficinas", "🏬": "grandes almacenes", "🏭": "fábrica", "🏪": "tienda 24 horas", "🏫": "colegio", "🏥": "hospital", "🏦": "banco", "🏨": "hotel", "⛪": "iglesia", "🕌": "mezquita", "🛕": "templo hindú", "🚀": "cohete", "🚁": "helicóptero", "🚂": "locomotora de vapor", "🚃": "vagón", "🚄": "tren de alta velocidad", "🚅": "tren bala", "🚆": "tren", "🚇": "metro", "🚈": "tren ligero", "🚉": "estación de tren", "🚊": "tranvía", "🚋": "vagón de tranvía", "🚌": "autobús", "🚍": "autobús próximo", "🚎": "trolebús", "🚏": "parada de autobús", "🚐": "minibús", "🚑": "ambulancia", "🚒": "coche de bomberos", "🚓": "coche de policía", "🚔": "coche de policía próximo", "🚕": "taxi", "🚖": "taxi próximo", "🚗": "coche auto coche", "🚘": "coche próximo", "🚙": "vehículo deportivo utilitario", "🚚": "camión de reparto", "🚛": "camión articulado", "🚜": "tractor", "🚝": "monorraíl", "🚞": "ferrocarril de montaña", "🚟": "ferrocarril de suspensión", "🚠": "teleférico de montaña", "🚡": "teleférico", "🚢": "barco", "🚣": "persona remando en un bote", "🚤": "lancha motora", "🚥": "semáforo horizontal", "🚦": "semáforo", "🚧": "obras", "🚨": "luces de policía", "🚩": "bandera triangular", "🚫": "prohibido", "🚬": "cigarrillo", "🏎": "coche de carreras", "🏍": "moto moto", "🛵": "scooter moto", "🚲": "bicicleta", "🛴": "patinete", "🛹": "monopatín", "🛺": "mototaxi", "⛽": "surtidor de gasolina nafta combustible gasoil", "🛣": "autopista", "🛤": "vía de tren", "⛴": "ferri", "🛥": "barco a motor", "✈": "avión", "🛩": "avioneta", "🛫": "avión despegando", "🛬": "avión aterrizando", "🪂": "paracaídas", "🛢": "barril de petróleo", "🅿": "aparcamiento", "🗺": "mapa mundial", "🧭": "brújula", "⛵": "velero", "🛶": "canoa", "👕": "camiseta ropa remera", "👖": "vaqueros ropa pantalon jean", "🧣": "bufanda", "🧤": "guantes", "🧥": "abrigo", "🧦": "calcetines", "👗": "vestido", "👘": "kimono", "🥻": "sari", "🩱": "traje de baño de una pieza", "🩲": "ropa interior", "🩳": "pantalones cortos", "👙": "bikini", "👚": "ropa de mujer", "👛": "monedero", "👜": "bolso", "👝": "bolso de mano", "🎒": "mochila escolar", "👞": "zapato de hombre", "👟": "zapatilla deportiva", "🥾": "bota de senderismo", "🥿": "bailarina", "👠": "zapato de tacón", "👡": "sandalia de mujer", "👢": "bota de mujer", "👑": "corona", "👒": "sombrero de mujer", "🎩": "sombrero de copa", "🎓": "birrete", "🧢": "gorra con visera", "⛑": "casco con una cruz blanca", "👓": "gafas", "🕶": "gafas de sol", "🥽": "gafas de protección", "🥼": "bata de laboratorio", "🦺": "chaleco de seguridad", "💄": "pintalabios", "💍": "anillo", "💎": "piedra preciosa", "💈": "poste de barbero", "✂": "tijeras", "🪒": "cuchilla de afeitar", "💊": "píldora remedio farmacia", "💉": "jeringuilla", "🩺": "estetoscopio", "🩹": "tirita", "🩸": "gota de sangre", "🧬": "adn", "🦷": "diente", "🧖": "persona en una sauna", "🛀": "persona en la bañera", "🛌": "persona en la cama", "💅": "pintarse las uñas", "💇": "persona cortándose el pelo", "🦰": "pelo pelirrojo", "🦱": "pelo rizado", "🦲": "sin pelo", "🦳": "pelo blanco", "🎮": "mando de videoconsola", "🕹": "joystick", "🎲": "dado", "🎯": "diana", "🎳": "bolos", "🎰": "máquina tragaperras", "🧩": "pieza de puzle", "🎨": "paleta de pintor", "🎬": "claqueta", "🎤": "micrófono", "🎧": "auricular", "🎸": "guitarra", "🎹": "teclado musical", "🎺": "trompeta", "🎻": "violín", "🥁": "tambor", "🎷": "saxofón", "📚": "libros", "📖": "libro abierto", "📕": "libro cerrado", "📗": "libro verde", "📘": "libro azul", "📙": "libro naranja", "📓": "cuaderno", "📒": "libro de contabilidad", "📝": "cuaderno de notas", "✏": "lápiz", "🖊": "bolígrafo", "🖋": "estilográfica", "🖌": "pincel", "🖍": "lápiz de cera", "📏": "regla", "📐": "escuadra", "📌": "chincheta", "📍": "chincheta redonda", "📎": "clip", "🖇": "clips unidos", "🗂": "separador de fichas", "📁": "carpeta de archivos", "📂": "carpeta de archivos abierta", "🗃": "archivador de tarjetas", "🗄": "archivador", "🗑": "papelera", "📱": "teléfono móvil celular telefono", "📲": "móvil con una flecha", "💻": "ordenador portátil", "🖥": "ordenador de sobremesa", "🖨": "impresora", "⌨": "teclado", "🖱": "ratón de ordenador", "💾": "disquete", "💿": "disco óptico", "📀": "disco dvd", "📷": "cámara de fotos", "📸": "cámara con flash", "📹": "videocámara", "🎥": "cámara de cine", "📞": "auricular de teléfono", "☎": "teléfono", "📟": "busca", "📠": "máquina de fax", "📺": "televisión", "📻": "radio", "🎙": "micrófono de estudio", "📡": "antena de satélite", "🔭": "telescopio", "🔬": "microscopio", "⚽": "balón de fútbol", "🏀": "balón de baloncesto", "🏈": "balón de fútbol americano", "⚾": "béisbol", "🎾": "pelota de tenis", "🏐": "pelota de voleibol", "🏉": "balón de rugby", "🎱": "bola negra de billar", "🏓": "tenis de mesa", "🏸": "bádminton", "🥊": "guante de boxeo", "🥋": "uniforme de artes marciales", "🥅": "portería", "⛳": "banderín en hoyo", "🏹": "arco y flecha", "🎣": "caña de pescar", "🎿": "esquís", "🏂": "practicante de snowboard", "🏋": "persona levantando pesas", "🚴": "persona en bicicleta", "🏊": "persona nadando", "🏆": "trofeo", "🏅": "medalla deportiva", "🎖": "medalla militar", "🥇": "medalla de oro", "🥈": "medalla de plata", "🥉": "medalla de bronce", "🐀": "rata", "🐁": "ratón", "🐂": "buey", "🐃": "búfalo de agua", "🐄": "vaca", "🐅": "tigre", "🐆": "leopardo", "🐇": "conejo", "🐈": "gato", "🐉": "dragón", "🐊": "cocodrilo", "🐋": "ballena", "🐌": "caracol", "🐍": "serpiente", "🐎": "caballo", "🐏": "carnero", "🐐": "cabra", "🐑": "oveja", "🐒": "mono", "🐓": "gallo", "🐔": "gallina", "🐕": "perro", "🐖": "cerdo", "🐗": "jabalí", "🐘": "elefante", "🐙": "pulpo", "🐚": "caracola", "🐛": "bicho", "🐜": "hormiga", "🐝": "abeja", "🐞": "mariquita", "🐟": "pez", "🐠": "pez tropical", "🐡": "pez globo", "🐢": "tortuga", "🐣": "pollito rompiendo el cascarón", "🐤": "pollito", "🐥": "pollito de frente", "🐦": "pájaro", "🐧": "pingüino", "🐨": "koala", "🐩": "caniche", "🐪": "dromedario", "🐫": "camello", "🐬": "delfín", "🐭": "cara de ratón", "🐮": "cara de vaca", "🐯": "cara de tigre", "🐰": "cara de conejo", "🐱": "cara de gato", "🐲": "cara de dragón", "🐳": "ballena soltando un chorro", "🐴": "cara de caballo", "🐵": "cara de mono", "🐶": "cara de perro", "🐷": "cara de cerdo", "🐸": "rana", "🐹": "hámster", "🐺": "lobo", "🐻": "oso", "🐼": "panda", "🐽": "nariz de cerdo", "🐾": "huellas de pezuñas", "🦀": "cangrejo", "🦁": "león", "🦂": "escorpión", "🦃": "pavo", "🦄": "unicornio", "🦅": "águila", "🦆": "pato", "🦇": "murciélago", "🦈": "tiburón", "🦉": "búho", "🦊": "zorro", "🦋": "mariposa", "🦌": "ciervo", "🦍": "gorila", "🦎": "lagarto", "🦏": "rinoceronte", "🦐": "gamba", "🦑": "calamar", "🦒": "jirafa", "🦓": "cebra", "🦔": "erizo", "🦕": "saurópodo", "🦖": "t-rex", "🦗": "grillo", "🦘": "canguro", "🦙": "llama", "🦚": "pavo real", "🦛": "hipopótamo", "🦜": "loro", "🦝": "mapache", "🦞": "bogavante", "🦟": "mosquito", "🦠": "microbio", "🦡": "tejón", "🦢": "cisne", "🦥": "perezoso", "🦦": "nutria", "🦧": "orangután", "🦨": "mofeta", "🦩": "flamenco", "🦪": "ostra", "🦮": "perro guía", "🌱": "planta joven", "🌿": "hierba", "☘": "trébol", "🍀": "trébol de cuatro hojas", "🌸": "flor de cerezo", "🌹": "rosa", "🌺": "flor de hibisco", "🌻": "girasol", "🌼": "flor", "🌷": "tulipán", "🌲": "árbol de hoja perenne", "🌳": "árbol de hoja caduca", "🌴": "palmera", "🌵": "cactus", "🌾": "espiga de arroz harina trigo", "🍁": "hoja de arce", "🍂": "hojas caídas", "🍃": "hojas revoloteando al viento", "🍄": "champiñón", "💐": "ramo de flores", "🌈": "arcoíris", "☀": "sol", "🌙": "luna", "⭐": "estrella", "🌟": "estrella brillante", "⚡": "alto voltaje", "❄": "copo de nieve", "☔": "paraguas con gotas de lluvia", "🌊": "ola de mar", "✅": "botón de marca de verificación", "❌": "marca de cruz", "⭕": "círculo rojo hueco", "❗": "exclamación roja", "❓": "interrogación roja", "💯": "cien puntos", "🔴": "círculo rojo", "🟠": "círculo naranja", "🟡": "círculo amarillo", "🟢": "círculo verde", "🔵": "círculo azul", "🟣": "círculo morado", "⚫": "círculo negro", "⚪": "círculo blanco", "🟤": "círculo marrón", "❤": "corazón rojo", "🧡": "corazón naranja", "💛": "corazón amarillo", "💚": "corazón verde", "💙": "corazón azul", "💜": "corazón morado", "🖤": "corazón negro", "🤍": "corazón blanco", "⏰": "reloj despertador", "⌛": "reloj de arena sin tiempo", "⏳": "reloj de arena con tiempo", "📅": "calendario", "📆": "calendario recortable", "🗓": "calendario de espiral", "📈": "gráfica de evolución ascendente", "📉": "gráfica de evolución descendente", "📊": "gráfico de barras", "🔔": "campana", "🔕": "campana con signo de cancelación", "⚠": "advertencia", "♻": "símbolo de reciclaje", "🆓": "botón free", "🆕": "botón new", "🆗": "botón ok"};
// Para gastos viejos sin ícono: busca un ícono cuyo nombre tenga la misma
// palabra que el gasto ("Queso" → 🧀). Palabra completa, así "moto" no cae
// en "locomotora". Si hay varios, gana el de nombre más corto (el más específico).
const _ICONOS_PREFERIDOS = {"sal": "🧂", "azucar": "🍬", "leche": "🥛", "harina": "🌾", "almidon": "🌾", "huevo": "🥚", "huevos": "🥚", "fideo": "🍝", "fideos": "🍝", "tallarin": "🍝", "tallarines": "🍝", "arroz": "🍚", "aceite": "🧴", "pan": "🍞", "panes": "🍞", "levadura": "🍞", "manteca": "🧈", "margarina": "🧈", "crema": "🥛", "queso": "🧀", "muzzarella": "🧀", "mozzarella": "🧀", "mozarela": "🧀", "cremoso": "🧀", "rallado": "🧀", "jamon": "🍖", "fiambre": "🍖", "salame": "🍖", "carne": "🥩", "asado": "🥩", "milanesa": "🥩", "pollo": "🍗", "pescado": "🐟", "tomate": "🍅", "cebolla": "🧅", "ajo": "🧄", "papa": "🥔", "papas": "🥔", "batata": "🍠", "zanahoria": "🥕", "zapallo": "🥕", "choclo": "🌽", "lechuga": "🥬", "verdura": "🥕", "verduras": "🥕", "fruta": "🍎", "frutas": "🍎", "limon": "🍋", "naranja": "🍊", "manzana": "🍎", "banana": "🍌", "frutilla": "🍓", "uva": "🍇", "durazno": "🍑", "palta": "🥑", "mayonesa": "🥫", "ketchup": "🥫", "mostaza": "🌭", "vinagre": "🍶", "pimienta": "🌶", "aji": "🌶", "oregano": "🌿", "perejil": "🌿", "dulce": "🍬", "caramelo": "🍬", "miel": "🍯", "chocolate": "🍫", "cacao": "🍫", "galletita": "🍪", "galletitas": "🍪", "galleta": "🍪", "gaseosa": "🥤", "coca": "🥤", "bebida": "🥤", "jugo": "🧃", "soda": "💧", "agua": "💧", "cerveza": "🍺", "birra": "🍺", "vino": "🍷", "cafe": "☕", "te": "🍵", "yerba": "🧉", "mate": "🧉", "helado": "🍦", "torta": "🍰", "pizza": "🍕", "empanada": "🥟", "empanadas": "🥟", "hamburguesa": "🍔", "fritas": "🍟", "sandwich": "🥪", "chipa": "🧀", "factura": "🥐", "facturas": "🥐", "medialuna": "🥐", "medialunas": "🥐", "croissant": "🥐", "comida": "🍽", "almuerzo": "🍽", "cena": "🍽", "desayuno": "☕", "merienda": "☕", "dulce de leche": "🍯", "papas fritas": "🍟", "polvo de hornear": "🍞", "azucar impalpable": "🍬", "jugo de naranja": "🍊", "bolsa": "🛍", "bolsas": "🛍", "envase": "📦", "envases": "📦", "caja": "📦", "cajas": "📦", "packaging": "📦", "etiqueta": "🏷", "etiquetas": "🏷", "cinta": "🧵", "servilleta": "🧻", "servilletas": "🧻", "papel": "🧻", "rollo": "🧻", "film": "🧻", "aluminio": "🧻", "detergente": "🧴", "lavandina": "🧴", "jabon": "🧼", "esponja": "🧽", "trapo": "🧽", "escoba": "🧹", "basura": "🗑", "limpieza": "🧼", "descartable": "🥤", "descartables": "🥤", "gas": "🔥", "garrafa": "🔥", "nafta": "⛽", "gasoil": "⛽", "combustible": "⛽", "luz": "💡", "electricidad": "💡", "internet": "💻", "wifi": "💻", "celular": "📱", "telefono": "📱", "recarga": "📱", "alquiler": "🏠", "expensas": "🏠", "impuesto": "🧾", "impuestos": "🧾", "boleta": "🧾", "ticket": "🧾", "moto": "🏍", "auto": "🚗", "taller": "🔧", "repuesto": "🔧", "repuestos": "🔧", "mecanico": "🔧", "herramienta": "🔧", "herramientas": "🔧", "lavado": "🧼", "ropa": "👕", "remera": "👕", "pantalon": "👖", "jean": "👖", "zapatillas": "👟", "zapatos": "👞", "medias": "🧦", "campera": "🧥", "remedio": "💊", "remedios": "💊", "farmacia": "💊", "medico": "🩺", "dentista": "🦷", "peluqueria": "💈", "corte": "✂", "regalo": "🎁", "cumpleanos": "🎂", "juguete": "🧸", "juguetes": "🧸", "super": "🛒", "supermercado": "🛒", "mercado": "🛒", "compras": "🛍", "pasaje": "🚌", "colectivo": "🚌", "taxi": "🚕", "uber": "🚕", "cine": "🎬", "netflix": "🎬", "salida": "🍻", "mascota": "🐶", "perro": "🐶", "gato": "🐱", "veterinario": "🐶", "colegio": "🎓", "curso": "🎓", "libro": "📚", "libros": "📚", "utiles": "✏", "lentes": "👓", "lente": "👓", "anteojos": "👓", "anteojo": "👓", "gafas": "👓", "lentes de sol": "🕶", "perfume": "🧴", "shampoo": "🧴", "champu": "🧴", "acondicionador": "🧴", "maquillaje": "💄", "labial": "💄", "esmalte": "💅", "unas": "💅", "manicura": "💅", "mochila": "🎒", "cartera": "👜", "billetera": "👛", "auriculares": "🎧", "cargador": "🔌", "cable": "🔌", "pilas": "🔋", "lamparita": "💡", "sombrero": "🎩", "gorra": "🧢", "bufanda": "🧣", "guantes": "🧤", "vestido": "👗", "pollera": "👗", "short": "🩳", "sandalias": "👡", "botas": "🥾", "anillo": "💍", "joya": "💎", "joyas": "💎", "cuaderno": "📓", "lapicera": "🖊", "lapiz": "✏", "fotocopias": "🖨", "impresion": "🖨", "impresora": "🖨", "computadora": "💻", "notebook": "💻", "tele": "📺", "television": "📺", "radio": "📻", "cumple": "🎂", "fiesta": "🎉", "flores": "💐", "planta": "🌱", "plantas": "🌱", "arbol": "🌳", "doctor": "🩺", "analisis": "🩺", "vacuna": "💉", "inyeccion": "💉", "pastillas": "💊", "vitaminas": "💊", "peluquero": "💈", "barba": "💈", "gimnasio": "🏋", "gym": "🏋", "futbol": "⚽", "pelota": "⚽", "balanceado": "🐶", "viaje": "✈", "vacaciones": "✈", "hotel": "🏨", "plata": "💵", "prestamo": "💵", "cuota": "💳", "tarjeta": "💳", "banco": "🏦", "seguro": "🧾", "multa": "🧾", "patente": "🧾", "estacionamiento": "🚗", "peaje": "🚗", "cochera": "🚗", "bicicleta": "🚲", "bici": "🚲", "sube": "🚌", "remis": "🚕", "membrillo": "🍐", "pera": "🍐", "anana": "🍍", "sandia": "🍉", "melon": "🍈", "cereza": "🍒", "coco": "🥥", "nuez": "🥜", "nueces": "🥜", "mani": "🥜", "almendra": "🥜", "almendras": "🥜", "pasas": "🍇", "pasa": "🍇", "canela": "🌿", "vainilla": "🌿", "esencia": "🧴", "colorante": "🧴", "grasa": "🧈", "tapas": "🥟", "tapa": "🥟", "masa": "🥟", "pochoclo": "🍿", "maiz": "🌽", "lenteja": "🥫", "lentejas": "🥫", "atun": "🐟", "sardina": "🐟", "salchicha": "🌭", "salchichas": "🌭", "chorizo": "🌭", "panceta": "🥓", "bacon": "🥓", "tostada": "🍞", "tostadas": "🍞", "bizcochuelo": "🍰", "premezcla": "🌾", "maicena": "🌾", "fecula": "🌾", "mandioca": "🍠", "polvillo": "🌾", "almidon de mandioca": "🌾", "bebe": "🧸", "nene": "🧸", "panales": "🧸"};
const _cacheIconoGasto = {};
function iconoAutoGasto(concepto) {
  const k = normalizarConcepto(concepto);
  if (!k) return null;
  // Lo que ya se cargó antes manda: si "Membrillo" se guardó con un ícono, vuelve a salir ese.
  // Solo cuenta lo que se eligió a mano: un ícono puesto por defecto no se "aprende".
  const previo = (STATE.remis || []).find(m => m.emojiManual && m.emoji && normalizarConcepto(m.concepto) === k);
  if (previo) return previo.emoji;
  if (k in _cacheIconoGasto) return _cacheIconoGasto[k];
  const valido = e => e && e in EMOJIS_GASTO_NOMBRES ? e : null;
  const variantesDe = p => [p, p.replace(/es$/, ''), p.replace(/s$/, '')].filter(v => v.length >= 2);
  let elegido = valido(_ICONOS_PREFERIDOS[k]); // la frase completa primero ("dulce de leche")
  const palabras = k.split(' ').filter(w => w.length >= 2);
  // después cada palabra, con la lista de palabras de uso diario
  for (let i = 0; !elegido && i < palabras.length; i++) {
    for (const v of variantesDe(palabras[i])) {
      elegido = valido(_ICONOS_PREFERIDOS[v]);
      if (elegido) break;
    }
  }
  // y por último, buscando la palabra en el nombre de cada ícono
  for (let i = 0; !elegido && i < palabras.length; i++) {
    if (palabras[i].length < 3) continue;
    const variantes = variantesDe(palabras[i]).filter(v => v.length >= 3);
    let mejorLargo = Infinity;
    for (const e in EMOJIS_GASTO_NOMBRES) {
      const toks = normalizarConcepto(EMOJIS_GASTO_NOMBRES[e]).split(' ');
      if (toks.length < mejorLargo && variantes.some(v => toks.includes(v))) { elegido = e; mejorLargo = toks.length; }
    }
  }
  _cacheIconoGasto[k] = elegido;
  return elegido;
}
let gastoCatActual = 'Comida';
let gastoEmojiActual = '🛒';
let gastoEmojiManual = false; // true si el usuario eligió el ícono a mano

function seleccionarEmojiGasto(e) {
  gastoEmojiActual = e;
  const btn = document.getElementById('gasto-icono-btn');
  if (btn) btn.textContent = e;
  document.querySelectorAll('#gasto-emoji-grid .emoji-opt').forEach(el => {
    el.classList.toggle('active', el.dataset.e === e);
  });
}

// Elegir un ícono a mano: desde ahí el nombre ya no lo cambia.
function elegirEmojiGasto(e) {
  gastoEmojiManual = true;
  seleccionarEmojiGasto(e);
}

// Mientras se escribe el nombre del gasto, el ícono se elige solo ("sal" → 🧂).
function autoIconoGasto() {
  if (gastoEmojiManual) return;
  const porDefecto = remisMovCategoria === 'insumos' ? '🛒' : '🛍';
  seleccionarEmojiGasto(iconoAutoGasto(document.getElementById('remis-mov-concepto').value) || porDefecto);
}

function togglePickerIcono() {
  const p = document.getElementById('gasto-picker');
  p.style.display = p.style.display === 'none' ? 'block' : 'none';
}

function pintarEmojisGasto() {
  const q = normalizarConcepto((document.getElementById('gasto-emoji-buscar') || {}).value);
  const cont = document.getElementById('gasto-emoji-cats');
  let lista;
  if (q) {
    // Buscando: se ignoran las pestañas y se miran todos los íconos por nombre.
    cont.innerHTML = '';
    lista = Object.keys(EMOJIS_GASTO_NOMBRES).filter(e => normalizarConcepto(EMOJIS_GASTO_NOMBRES[e]).includes(q));
  } else {
    cont.innerHTML = Object.keys(EMOJIS_GASTO_CATS).map(n =>
      `<button class="${n === gastoCatActual ? 'active' : ''}" onclick="elegirCatEmojiGasto('${n}')">${n}</button>`).join('');
    lista = EMOJIS_GASTO_CATS[gastoCatActual];
  }
  document.getElementById('gasto-emoji-grid').innerHTML = lista.length
    ? lista.map(e => `<div class="emoji-opt" data-e="${e}" onclick="elegirEmojiGasto('${e}')">${e}</div>`).join('')
    : '<div class="empty" style="grid-column:1/-1;">No hay íconos con ese nombre.</div>';
  seleccionarEmojiGasto(gastoEmojiActual);
}

function elegirCatEmojiGasto(nombre) {
  gastoCatActual = nombre;
  document.getElementById('gasto-emoji-buscar').value = '';
  pintarEmojisGasto();
  document.getElementById('gasto-emoji-grid').scrollTop = 0;
}

function abrirRemisMov(categoria) {
  remisMovCategoria = categoria;
  document.getElementById('remis-mov-title').textContent = categoria === 'insumos' ? 'Gasto de insumos' : 'Gasto personal';
  document.getElementById('remis-mov-monto').value = '';
  document.getElementById('remis-mov-monto').style.borderColor = '';
  document.getElementById('remis-mov-concepto').value = '';
  document.getElementById('remis-mov-concepto').style.borderColor = 'var(--border)';
  gastoCatActual = 'Compras y casa';
  document.getElementById('gasto-emoji-buscar').value = '';
  gastoEmojiManual = false;
  gastoEmojiActual = categoria === 'insumos' ? '🛒' : '🛍';
  document.getElementById('gasto-picker').style.display = 'none';
  pintarEmojisGasto();
  seleccionarEmojiGasto(gastoEmojiActual);
  mostrarOverlay('overlay-remis-mov');
}

async function confirmarRemisMov() {
  if (!navigator.onLine) { showToast("Necesitás conexión para registrar gastos de forma segura."); return; }
  const montoInput = document.getElementById('remis-mov-monto');
  const conceptoInput = document.getElementById('remis-mov-concepto');
  const monto = parseMiles(montoInput.value);
  const concepto = conceptoInput.value.trim();

  const faltantes = [];
  if (!monto || monto <= 0) faltantes.push('Monto');
  if (!concepto) faltantes.push('Gasto');
  montoInput.style.borderColor = (!monto || monto <= 0) ? 'var(--red)' : '';
  conceptoInput.style.borderColor = !concepto ? 'var(--red)' : 'var(--border)';
  if (faltantes.length > 0) {
    showToast('Completá: ' + faltantes.join(', '));
    return;
  }
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }

  const categoriaAlMomento = remisMovCategoria;
  const emoji = gastoEmojiActual;

  // Mostramos todo resuelto de inmediato, sin esperar la confirmación de
  // Firebase, y mandamos el guardado real en paralelo, en segundo plano.
  STATE.caja.total = (STATE.caja.total || 0) - monto;
  cerrarModal('overlay-remis-mov');
  showToastExito((categoriaAlMomento === 'insumos' ? 'Gasto de insumos' : 'Gasto personal') + ' registrado');
  renderCaja();

  try {
    await Promise.all([
      db.collection('doldichipa_remis').add({
        ts: Date.now(),
        tipo: 'gasto',
        categoria: categoriaAlMomento,
        monto,
        concepto,
        emoji,
        ...(gastoEmojiManual ? { emojiManual: true } : {})
      }),
      saveCaja(-monto)
    ]);
  } catch (e) {
    showToast('⚠️ Este gasto no llegó a guardarse en la nube, revisalo');
  }
}

/* ================= CAJA (total en mano) ================= */
function renderCaja() {
  document.getElementById('caja-total').textContent = fmtMoney(STATE.caja.total || 0);
}

function abrirAjustarCaja() {
  const val = STATE.caja.total || 0;
  document.getElementById('ajustar-caja-input').value = val ? val.toLocaleString('es-AR') : '';
  document.getElementById('ajustar-caja-input').style.borderColor = 'var(--border)';
  mostrarOverlay('overlay-ajustar-caja');
}

async function confirmarAjustarCaja() {
  if (!navigator.onLine) { showToast("Necesitás conexión para ajustar caja."); return; }
  const input = document.getElementById('ajustar-caja-input');
  const val = parseMiles(input.value);
  if (val < 0 || input.value.trim() === '') {
    input.style.borderColor = 'var(--red)';
    showToast('Ingresá un monto válido');
    return;
  }
  input.style.borderColor = 'var(--border)';
  STATE.caja.total = val;
  cerrarModal('overlay-ajustar-caja');
  showToastExito('Saldo actualizado');
  renderCaja();
  const ok = await saveCaja();
  if (!ok) showToast('⚠️ El nuevo saldo no llegó a guardarse en la nube, revisalo');
}

/* ================= RESUMEN GENERAL (comparte el período con Ventas) ================= */

function renderResumen() {
  const rangoActual = claveYEtiquetaPeriodo(fechaReferenciaVentas(), periodoVentas);
  const ventasList = STATE.ventas.filter(v => v.ts >= rangoActual.inicio && v.ts < rangoActual.fin && (localidadFiltroVentas === 'todas' || v.localidad === localidadFiltroVentas));
  const totalChipa = ventasList.reduce((s, v) => s + v.monto, 0);
  const remisList = STATE.remis.filter(m => m.ts >= rangoActual.inicio && m.ts < rangoActual.fin);
  // Ya no se registran ingresos acá (dejaste de trabajar de remis). Los
  // movimientos viejos sin categoría se siguen respetando para no perder
  // el historial: si eran "ingreso" restan del total gastado, si eran
  // "gasto" suman, igual que siempre.
  // Delivery ya no es una categoría aparte: lo viejo se cuenta como insumos.
  const totalInsumos = remisList.filter(m => m.categoria === 'insumos' || m.categoria === 'delivery').reduce((s, m) => s + m.monto, 0);
  const totalPersonal = remisList.filter(m => m.categoria === 'personal').reduce((s, m) => s + m.monto, 0);
  const totalViejo = remisList.filter(m => !m.categoria).reduce((s, m) => s + (m.tipo === 'ingreso' ? -m.monto : m.monto), 0);
  document.getElementById('resumen-chipa').textContent = fmtMoney(totalChipa);
  document.getElementById('resumen-insumos-detalle').textContent = fmtMoney(totalInsumos);
  document.getElementById('resumen-personal-detalle').textContent = fmtMoney(totalPersonal + totalViejo);

  const fechaRef = new Date(fechaReferenciaVentas());
  const nombrePeriodo = periodoVentas === 'dia' ? 'hoy' : periodoVentas === 'semana' ? 'esta semana' : (mesOffsetVentas === 0 ? 'este mes' : fechaRef.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' }));

  const gananciaLabelEl = document.getElementById('resumen-ganancia-label');
  const gananciaEl = document.getElementById('resumen-ganancia');
  const filaVendiste = document.getElementById('fila-vendiste-detalle');
  const filaInsumos = document.getElementById('fila-insumos-detalle');

  if (periodoVentas === 'dia') {
    // Comprás insumos cada tanto (una vez por semana, cada dos semanas...),
    // no todos los días. Restar la compra de insumos en el mismo día que se
    // hizo da números falsos (un día parece pérdida total, otro parece
    // 100% ganancia). Por eso en "Día" solo mostramos lo vendido, sin restar.
    if (gananciaLabelEl) gananciaLabelEl.textContent = 'Vendiste hoy';
    if (gananciaEl) {
      gananciaEl.textContent = fmtMoney(totalChipa);
      gananciaEl.style.color = 'var(--text)';
    }
    if (filaVendiste) filaVendiste.style.display = 'none';
    if (filaInsumos) filaInsumos.style.display = 'none';
  } else {
    // En Semana o Mes ya entra tanto lo comprado como lo vendido con eso,
    // así que la resta (ganancia real) tiene sentido.
    const ganancia = totalChipa - totalInsumos;
    if (gananciaLabelEl) gananciaLabelEl.textContent = 'Ganancia de ' + nombrePeriodo;
    if (gananciaEl) {
      gananciaEl.textContent = fmtMoney(ganancia);
      gananciaEl.style.color = ganancia >= 0 ? 'var(--green)' : 'var(--red)';
    }
    if (filaVendiste) filaVendiste.style.display = 'flex';
    if (filaInsumos) filaInsumos.style.display = 'flex';
  }

  // Navegador de mes: solo se ve con "Mes" elegido, y muestra qué mes estás mirando.
  const navLabelEl = document.getElementById('mes-navegador-label');
  const navSiguienteEl = document.getElementById('mes-navegador-siguiente');
  if (navLabelEl) {
    const nombreMesNav = fechaRef.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
    navLabelEl.textContent = nombreMesNav.charAt(0).toUpperCase() + nombreMesNav.slice(1);
  }
  if (navSiguienteEl) navSiguienteEl.style.opacity = (mesOffsetVentas === 0) ? '0.3' : '1';

  renderHistorial();
}


// Claves de los "baldes" (día/semana/mes) que el usuario tocó para
// desplegar el detalle de ventas de ese período, tipo acordeón.
let historialExpandido = new Set();

function toggleHistorialRow(clave) {
  if (historialExpandido.has(clave)) historialExpandido.delete(clave);
  else historialExpandido.add(clave);
  renderHistorial();
}

// Clave y etiqueta de cada "balde" de tiempo, según el período elegido.
function claveYEtiquetaPeriodo(ts, tipo) {
  const d = new Date(ts);
  if (tipo === 'dia') {
    const clave = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const etiqueta = d.toLocaleDateString('es-AR', {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit'
    });
    const inicio = new Date(d);
    inicio.setHours(0, 0, 0, 0);
    return {
      clave,
      etiqueta,
      orden: inicio.getTime(),
      inicio: inicio.getTime(),
      fin: inicio.getTime() + 24 * 60 * 60 * 1000
    };
  }
  if (tipo === 'semana') {
    // Semana que arranca el lunes.
    const diaSemana = (d.getDay() + 6) % 7; // 0 = lunes
    const lunes = new Date(d);
    lunes.setHours(0, 0, 0, 0);
    lunes.setDate(d.getDate() - diaSemana);
    const clave = lunes.getFullYear() + '-' + String(lunes.getMonth() + 1).padStart(2, '0') + '-' + String(lunes.getDate()).padStart(2, '0');
    const etiqueta = 'Semana del ' + lunes.toLocaleDateString('es-AR', {
      day: '2-digit',
      month: '2-digit'
    });
    return {
      clave,
      etiqueta,
      orden: lunes.getTime(),
      inicio: lunes.getTime(),
      fin: lunes.getTime() + 7 * 24 * 60 * 60 * 1000
    };
  }
  // mes
  const clave = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const etiqueta = d.toLocaleDateString('es-AR', {
    month: 'long',
    year: 'numeric'
  });
  const inicioMes = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const finMes = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
  return {
    clave,
    etiqueta,
    orden: inicioMes,
    inicio: inicioMes,
    fin: finMes
  };
}

function agruparPorPeriodo(tipo) {
  const buckets = {};
  STATE.ventas.filter(v => localidadFiltroVentas === 'todas' || v.localidad === localidadFiltroVentas).forEach(v => {
    const {
      clave,
      etiqueta,
      orden,
      inicio,
      fin
    } = claveYEtiquetaPeriodo(v.ts, tipo);
    if (!buckets[clave]) buckets[clave] = {
      clave,
      etiqueta,
      orden,
      inicio,
      fin,
      total: 0
    };
    buckets[clave].total += v.monto;
  });
  return Object.values(buckets).sort((a, b) => b.orden - a.orden);
}

function renderHistorial() {
  const wrap = document.getElementById('historial-lista');
  if (!wrap) return;
  let datos = agruparPorPeriodo(periodoVentas);
  if (datos.length === 0) {
    wrap.innerHTML = '<div class="empty">Todavía no hay ventas registradas.</div>';
    return;
  }

  // Del más nuevo al más viejo: Octubre, Septiembre, Agosto...
  datos = datos.slice(0, 14);

  wrap.innerHTML = datos.map((d, idx) => {
    const etiqueta = d.etiqueta.charAt(0).toUpperCase() + d.etiqueta.slice(1);
    const abierto = historialExpandido.has(d.clave);
    const claveEscapada = String(d.clave).replace(/'/g, "\\'");

    let detalleHtml = '';
    if (abierto) {
      const ventasDelPeriodo = STATE.ventas
        .filter(v => v.ts >= d.inicio && v.ts < d.fin && (localidadFiltroVentas === 'todas' || v.localidad === localidadFiltroVentas))
        .sort((a, b) => b.ts - a.ts);
      if (ventasDelPeriodo.length === 0) {
        detalleHtml = '<div class="empty" style="padding:10px 0 2px;">No hay ventas registradas en este período.</div>';
      } else {
        const subgrupos = agruparVentasPorPedido(ventasDelPeriodo);
        detalleHtml = renderFilasVentas(subgrupos, { mostrarFecha: periodoVentas !== 'dia' });
      }
    }

    return `<div class="historial-row">
      <div class="historial-top" onclick="toggleHistorialRow('${claveEscapada}')">
        <span class="historial-label">${abierto ? '▾' : '▸'} ${etiqueta}</span>
        <span class="historial-monto">${fmtMoney(d.total)}</span>
      </div>
      ${abierto ? `<div class="historial-detalle">${detalleHtml}</div>` : ''}
    </div>`;
  }).join('');
}

/* ================= DEBE (ventas entregadas pero no cobradas) ================= */

function actualizarBadgeDeudas() {
  const badge = document.getElementById('debe-badge');
  if (!badge) return;
  const cantidad = STATE.ventas.reduce((n,v)=>n+(v.pagado === false ? 1 : 0),0) + (STATE.cobrar || []).length;
  badge.style.display = cantidad ? 'inline-block' : 'none';
  badge.textContent = cantidad;
}
function renderDebe() {
  const wrap = document.getElementById('debe-lista');
  const totalEl = document.getElementById('debe-total');
  const badgeEl = document.getElementById('debe-badge');
  if (!wrap) return;

  const pendientes = STATE.ventas.filter(v => v.pagado === false).sort((a, b) => a.ts - b.ts); // más viejo primero
  const anteriores = STATE.cobrar || [];
  const total = pendientes.reduce((s, v) => s + v.monto, 0) + anteriores.reduce((s, d) => s + d.monto, 0);
  if (totalEl) totalEl.textContent = fmtMoney(total);
  const cantidad = pendientes.length + anteriores.length;
  if (badgeEl) {
    if (cantidad > 0) {
      badgeEl.style.display = 'inline-block';
      badgeEl.textContent = cantidad;
    } else {
      badgeEl.style.display = 'none';
    }
  }

  if (cantidad === 0) {
    wrap.innerHTML = '<div class="empty">Nadie te debe nada por ahora 🎉</div>';
    return;
  }

  const ahora = Date.now();
  const haceTexto = ms => {
    const min = Math.floor(ms / 60000);
    if (min < 60) return 'hace ' + Math.max(1, min) + ' min';
    const horas = Math.floor(min / 60);
    if (horas < 24) return 'hace ' + horas + (horas === 1 ? ' hora' : ' horas');
    const dias = Math.floor(horas / 24);
    return 'hace ' + dias + (dias === 1 ? ' día' : ' días');
  };

  const subgrupos = agruparVentasPorPedido(pendientes);
  const htmlVentas = subgrupos.map(sg => {
    const nombre = sg.items[0].clienteNombre || 'Sin nombre';
    const nombresTxt = sg.items.map(i => {
      const nombreProd = STATE.productos[i.prod] ? STATE.productos[i.prod].label : i.prod;
      return i.qtyLabel ? (i.qtyLabel + ' de ' + nombreProd) : nombreProd;
    }).join(', ');
    const idsJson = JSON.stringify(sg.ids).replace(/"/g, '&quot;');
    return `<div class="debe-item">
      <div class="nom">${nombre}</div>
      <div class="monto">${fmtMoney(sg.monto)}</div>
      <div class="det">${nombresTxt} · ${haceTexto(ahora - sg.ts)}</div>
      <button class="acc" onclick='pagarVentaUI(${idsJson}, ${sg.monto}, ${JSON.stringify(nombre).replace(/"/g, "&quot;").replace(/'/g, "&#39;")})'>Ya pagó</button>
    </div>`;
  }).join('');
  const htmlAnteriores = anteriores.map(d => `<div class="debe-item">
      <div class="nom">${d.cliente} <span class="tag-ant">Anterior</span></div>
      <div class="monto">${fmtMoney(d.monto)}</div>
      <div class="det">Del cuaderno · ${haceTexto(ahora - (d.creadoTs || ahora))}</div>
      <button class="acc" onclick="marcarCobrarPagadoUI('${d.id}', '${(d.cliente || '').replace(/'/g, "\\'")}')">Ya pagó</button>
    </div>`).join('');
  wrap.innerHTML = htmlVentas + htmlAnteriores;
}

// ---- Deudas anteriores (cuaderno de antes del sistema) ----
function abrirCobrarForm() {
  document.getElementById('cobrar-cliente').value = '';
  document.getElementById('cobrar-monto').value = '';
  document.getElementById('cobrar-cliente').style.borderColor = 'var(--border)';
  document.getElementById('cobrar-monto').style.borderColor = '';
  mostrarOverlay('overlay-cobrar-form');
}

async function confirmarCobrar() {
  const clienteInput = document.getElementById('cobrar-cliente');
  const montoInput = document.getElementById('cobrar-monto');
  const cliente = clienteInput.value.trim();
  const monto = parseMiles(montoInput.value);
  clienteInput.style.borderColor = !cliente ? 'var(--red)' : 'var(--border)';
  montoInput.style.borderColor = (!monto || monto <= 0) ? 'var(--red)' : '';
  if (!cliente || !monto || monto <= 0) {
    showToast('Completá: ' + [!cliente ? 'Cliente' : '', (!monto || monto <= 0) ? 'Monto' : ''].filter(Boolean).join(', '));
    return;
  }
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }
  cerrarModal('overlay-cobrar-form');
  try {
    await db.collection('doldichipa_cobrar').add({ cliente, monto, creadoTs: Date.now() });
    showToastExito('Anotado: te debe ' + fmtMoney(monto));
  } catch (e) {
    showToast('⚠️ Esa deuda no llegó a guardarse en la nube, revisala');
  }
}

// Cobros: leer el estado real en Firestore y actualizar deuda y caja juntos.
const _tachadosEnProceso = new Set();

function saldoCajaDocumento(doc) {
  const d = doc.exists ? doc.data() : {};
  const saldo = typeof d.total === 'number' ? d.total : ((d.efectivo || 0) + (d.transferencia || 0));
  if (!Number.isFinite(saldo)) throw new Error('Saldo inválido');
  return saldo;
}

async function cobrarDeudasAtomico(ids, anterior = false) {
  const unicos = [...new Set(ids)];
  const caja = db.collection('doldichipa').doc('caja');
  const refs = unicos.map(id => db.collection(anterior ? 'doldichipa_cobrar' : 'doldichipa_ventas').doc(id));
  return db.runTransaction(async tx => {
    const [docs, cajaDoc] = await Promise.all([Promise.all(refs.map(ref => tx.get(ref))), tx.get(caja)]);
    const pendientes = docs.filter(d => d.exists && (anterior || d.data().pagado === false));
    if (!pendientes.length) return { cantidad: 0, monto: 0 };
    let monto = 0;
    for (const d of pendientes) {
      const valor = d.data().monto;
      if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0) throw new Error('Importe inválido');
      monto += valor;
    }
    const ts = Date.now();
    for (const d of pendientes) {
      if (anterior) {
        const historial = db.collection('doldichipa_cobros').doc('anterior_' + d.id);
        tx.set(historial, { ...d.data(), deudaId: d.id, cobradoTs: ts });
        tx.delete(d.ref);
      } else {
        tx.update(d.ref, { pagado: true, cobradoTs: ts, cajaAcreditada: true });
      }
    }
    tx.set(caja, { total: saldoCajaDocumento(cajaDoc) + monto }, { merge: true });
    return { cantidad: pendientes.length, monto };
  });
}

function marcarCobrarPagadoUI(id, cliente) {
  confirmarAccion('Ya pagó: ' + cliente,
    'El importe ingresará a Caja. No modifica las ventas ni el stock.',
    () => tacharCobrar(id));
}

async function tacharCobrar(id) {
  await ejecutarCobro([id], true);
}

function pagarVentaUI(ids, monto, nombre) {
  confirmarAccion('Ya pagó: ' + nombre,
    'Se ingresará a Caja el importe pendiente. No se descontará stock ni se duplicará la venta.',
    () => tacharVenta(ids));
}

async function tacharVenta(ids) {
  await ejecutarCobro(ids, false);
}

async function ejecutarCobro(ids, anterior) {
  const clave = (anterior ? 'anterior:' : 'venta:') + [...new Set(ids)].sort().join(',');
  if (_tachadosEnProceso.has(clave)) return;
  if (!db) { showToast('No está conectado a la nube (menú → Configuración)'); return; }
  if (!navigator.onLine && window.doldiEncolarCobro) { window.doldiEncolarCobro(ids, anterior); return; }
  _tachadosEnProceso.add(clave);
  showToast('Confirmando cobro…');
  try {
    const resultado = await cobrarDeudasAtomico(ids, anterior);
    // Los listeners de Firestore actualizan caja y lista de deudas.
    showToastExito(resultado.cantidad ? 'Cobrado e ingresado a Caja: ' + fmtMoney(resultado.monto) : 'El cobro ya no está pendiente');
  } catch (e) {
    console.error('Error al cobrar deuda:', e);
    showToast('No se pudo confirmar el cobro. Revisá la conexión y probá de nuevo.');
  } finally {
    _tachadosEnProceso.delete(clave);
  }
}

/* ================= DEBO (plata que yo le debo a otros) ================= */
// A diferencia de "Debe", esto es solo una lista/recordatorio manual: no
// toca la Caja ni los Gastos para nada. Vos la cargás y la vas borrando a
// mano cuando pagás.

function abrirDeboForm() {
  document.getElementById('debo-concepto').value = '';
  document.getElementById('debo-monto').value = '';
  document.getElementById('debo-vence').value = '';
  document.getElementById('debo-concepto').style.borderColor = 'var(--border)';
  document.getElementById('debo-monto').style.borderColor = 'var(--border)';
  mostrarOverlay('overlay-debo-form');
}

async function confirmarDebo() {
  const conceptoInput = document.getElementById('debo-concepto');
  const montoInput = document.getElementById('debo-monto');
  const venceInput = document.getElementById('debo-vence');
  const concepto = conceptoInput.value.trim();
  const monto = parseMiles(montoInput.value);

  let faltantes = [];
  if (!concepto) faltantes.push('A quién le debés');
  if (!monto || monto <= 0) faltantes.push('Monto');
  conceptoInput.style.borderColor = !concepto ? 'var(--red)' : 'var(--border)';
  montoInput.style.borderColor = (!monto || monto <= 0) ? 'var(--red)' : 'var(--border)';
  if (faltantes.length > 0) {
    showToast('Completá: ' + faltantes.join(', '));
    return;
  }
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }

  cerrarModal('overlay-debo-form');
  try {
    await db.collection('doldichipa_debo').add({
      concepto,
      monto,
      vence: venceInput.value || null,
      creadoTs: Date.now()
    });
  } catch (e) {
    showToast('⚠️ Esa deuda no llegó a guardarse en la nube, revisala');
  }
}

function renderDebo() {
  const wrap = document.getElementById('debo-lista');
  const totalEl = document.getElementById('debo-total');
  if (!wrap) return;

  const total = STATE.debo.reduce((s, d) => s + d.monto, 0);
  if (totalEl) totalEl.textContent = fmtMoney(total);

  if (STATE.debo.length === 0) {
    wrap.innerHTML = '<div class="empty">No tenés deudas anotadas 🎉</div>';
    return;
  }

  const nombreMesVence = vence => {
    if (!vence) return '';
    const [anio, mes] = vence.split('-').map(Number);
    const d = new Date(anio, mes - 1, 1);
    const nombre = d.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
    return ' · vence ' + nombre.charAt(0).toUpperCase() + nombre.slice(1);
  };

  wrap.innerHTML = STATE.debo.map(d => `
    <div class="venta-item">
      <div style="flex:1;">
        <div class="p">${d.concepto}</div>
        <div class="t">${nombreMesVence(d.vence).replace(' · ', '')}</div>
      </div>
      <div class="m">${fmtMoney(d.monto)}</div>
      <button class="btn btn-sm btn-green" style="padding:6px 10px; margin-left:8px;" onclick="marcarDeboPagadoUI('${d.id}', '${(d.concepto || '').replace(/'/g, "\\'")}')">Ya pagué</button>
    </div>
  `).join('');
}

// "Yo debo" es un anotador: tachar una deuda solo la saca de la lista. No toca
// la Caja, ni las ventas, ni el stock, ni los gastos.
function marcarDeboPagadoUI(id, concepto) {
  confirmarAccion(
    'Ya pagué: ' + concepto,
    'Solo se saca de la lista. No toca la Caja, ni las ventas, ni el stock.',
    () => marcarDeboPagadoConfirmado(id)
  );
}

const _deudasEnProceso = new Set();
async function marcarDeboPagadoConfirmado(id) {
  if (_deudasEnProceso.has(id)) return;
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }
  _deudasEnProceso.add(id);
  try {
    await db.collection('doldichipa_debo').doc(id).delete();
    STATE.debo = STATE.debo.filter(d => d.id !== id);
    renderDebo();
    showToastExito('Tachado de la lista');
  } catch (e) {
    showToast('No se pudo tachar, probá de nuevo');
  } finally {
    _deudasEnProceso.delete(id);
  }
}


function labelTipoPremio(tipo) {
  return {
    envio_gratis: 'Envío gratis',
    descuento_pct: 'Descuento %',
    descuento_monto: 'Descuento $ fijo',
    producto_gratis: 'Producto gratis'
  } [tipo] || tipo;
}

function detallePremio(p) {
  if (p.tipo === 'envio_gratis') return 'El pedido no paga envío';
  if (p.tipo === 'descuento_pct') return p.valor + '% de descuento en el pedido';
  if (p.tipo === 'descuento_monto') return fmtMoney(p.valor) + ' de descuento en el pedido';
  if (p.tipo === 'producto_gratis') return 'Si el pedido tiene ' + p.cantidadLabel + ' o más de ' + (STATE.productos[p.prod] ? STATE.productos[p.prod].label : p.prod) + ', esa parte sale gratis';
  return '';
}

function renderPremios() {
  const wrap = document.getElementById('premios-lista');
  if (!wrap) return;
  if (STATE.premios.length === 0) {
    wrap.innerHTML = '<div class="empty">Todavía no cargaste ningún premio.</div>';
    return;
  }
  wrap.innerHTML = STATE.premios.map(p => `
    <div class="prod-row">
      <div style="flex:1;">
        <div class="prod-name">${p.nombre}</div>
        <div class="unit-tag">${detallePremio(p)}</div>
      </div>
      <div class="stock-num" style="color:var(--orange-dark);">${p.costoPuntos} pts</div>
      <button class="btn btn-sm btn-ghost" style="padding:6px 10px;" onclick="eliminarPremioUI('${p.id}')">✕</button>
    </div>
  `).join('');
}

let tipoPremioActual = 'envio_gratis';

function abrirPremioForm() {
  document.getElementById('premio-nombre').value = '';
  document.getElementById('premio-costo-puntos').value = '';
  tipoPremioActual = 'envio_gratis';
  seleccionarTipoPremio('envio_gratis');
  mostrarOverlay('overlay-premio-form');
}

function seleccionarTipoPremio(tipo) {
  tipoPremioActual = tipo;
  ['envio_gratis', 'producto_gratis'].forEach(t => {
    document.getElementById('premio-tipo-' + t).style.background = (t === tipo) ? 'var(--orange-soft)' : '';
  });
  const extra = document.getElementById('premio-campos-extra');
  if (tipo === 'producto_gratis') {
    const ids = productosOrdenados();
    if (ids.length === 0) {
      extra.innerHTML = '<p class="muted" style="margin:8px 0;">Todavía no cargaste productos.</p>';
      return;
    }
    extra.innerHTML = `
      <p class="muted" style="font-weight:700; margin:8px 0; font-size:12px; text-transform:uppercase;">Producto a regalar</p>
      <div class="grid3" style="margin-bottom:10px;">
        ${ids.map(id => `<div class="qty-btn" id="premio-prod-${id}" onclick="seleccionarProdPremio('${id}')">${STATE.productos[id].label}</div>`).join('')}
      </div>
      <div id="premio-cantidad-opts"></div>
    `;
    seleccionarProdPremio(ids[0]);
  } else {
    extra.innerHTML = '';
  }
}

let premioProdActual = null;
let premioCantidadActual = null;

function seleccionarProdPremio(prod) {
  premioProdActual = prod;
  productosOrdenados().forEach(p => {
    const el = document.getElementById('premio-prod-' + p);
    if (el) el.style.background = (p === prod) ? 'var(--orange-soft)' : '';
  });
  const wrap = document.getElementById('premio-cantidad-opts');
  const producto = STATE.productos[prod];
  const opts = producto.pricingMode === 'libre' ? [{
    key: 'unidad',
    label: '1 ' + producto.unit,
    qty: 1
  }] : (producto.variantes || []).filter((o, i, arr) => i < arr.length - 1 || arr.length === 1);
  premioCantidadActual = opts[0];
  wrap.innerHTML = '<div class="grid3">' + opts.map((o, i) => `<div class="qty-btn premio-cant-opt" data-idx="${i}" style="${i===0?'background:var(--orange-soft);':''}" onclick="seleccionarCantidadPremio(${i})">${o.label}</div>`).join('') + '</div>';
  wrap._opts = opts;
}

function seleccionarCantidadPremio(idx) {
  const wrap = document.getElementById('premio-cantidad-opts');
  premioCantidadActual = wrap._opts[idx];
  wrap.querySelectorAll('.premio-cant-opt').forEach(el => {
    el.style.background = (Number(el.dataset.idx) === idx) ? 'var(--orange-soft)' : '';
  });
}

async function guardarPremioForm() {
  const nombre = document.getElementById('premio-nombre').value.trim();
  const costoPuntos = Number(document.getElementById('premio-costo-puntos').value);
  if (!nombre || !costoPuntos || costoPuntos <= 0) {
    showToast('Completá el nombre y el costo en puntos');
    return;
  }
  const premio = {
    nombre,
    tipo: tipoPremioActual,
    costoPuntos
  };
  if (tipoPremioActual === 'producto_gratis') {
    premio.prod = premioProdActual;
    premio.cantidadKey = premioCantidadActual.key;
    premio.cantidadLabel = premioCantidadActual.label;
    premio.cantidadQty = premioCantidadActual.qty;
  }
  cerrarModal('overlay-premio-form');
  showToastExito('Premio guardado');
  const ok = await addPremio(premio);
  if (!ok) showToast('⚠️ El premio no llegó a guardarse en la nube, revisalo');
}

async function eliminarPremioUI(id) {
  const ok = await eliminarPremio(id);
  if (ok) showToastExito('Premio eliminado');
}

/* ================= CLIENTES ================= */
function fmtFecha(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

const DNI_MIN_DIGITOS = 6;

async function eliminarCliente(dni) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return false;
  }
  try {
    await db.collection('doldichipa_clientes').doc(dni).delete();
    return true;
  } catch (e) {
    showToast('No se pudo eliminar el cliente');
    return false;
  }
}

async function eliminarClienteUI(dni, nombre) {
  const texto = document.getElementById('confirm-eliminar-cliente-texto');
  texto.textContent = '¿Eliminar a ' + (nombre || 'este cliente') + ' (DNI ' + dni + ')?';
  const btn = document.getElementById('confirm-eliminar-cliente-btn');
  btn.onclick = async () => {
    cerrarModal('overlay-confirm-eliminar-cliente');
    const eliminado = await eliminarCliente(dni);
    if (eliminado) showToastExito('Cliente eliminado');
  };
  mostrarOverlay('overlay-confirm-eliminar-cliente');
}

function buscarClienteEnMemoria(dni) {
  return STATE.clientes.find(c => c.dni === dni) || null;
}

function renderListaClientes() {
  const wrap = document.getElementById('clientes-lista');
  if (!wrap) return;
  const termino = (document.getElementById('clientes-buscar-input') || {}).value || '';
  const t = termino.trim().toLowerCase();
  let lista = STATE.clientes.slice().sort((a, b) => (b.puntos || 0) - (a.puntos || 0));
  if (t) {
    lista = lista.filter(c => (c.nombre || '').toLowerCase().includes(t) || c.dni.includes(t));
  }
  if (lista.length === 0) {
    wrap.innerHTML = '<div class="empty">' + (t ? 'No se encontró ningún cliente.' : 'Todavía no hay clientes cargados. Se crean solos al vender.') + '</div>';
    return;
  }
  wrap.innerHTML = lista.map(c => {
    const puntos = puntosVigentes(c);
    return `<div class="prod-row">
      <div style="flex:1;">
        <div class="prod-name">${c.nombre || 'Sin nombre'}</div>
        <div class="unit-tag">DNI ${c.dni} · Última compra: ${fmtFecha(c.ultimaCompra)}</div>
      </div>
      <div class="stock-num" style="color:var(--orange-dark);">${puntos} pts</div>
      <button class="btn btn-sm btn-ghost solo-dueno" style="padding:6px 10px;" onclick="eliminarClienteUI('${c.dni}', '${(c.nombre || '').replace(/'/g, "\\'")}')" aria-label="Eliminar cliente">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="3 6 5 6 21 6" />
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
          <path d="M10 11v6" />
          <path d="M14 11v6" />
          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
        </svg>
      </button>
    </div>`;
  }).join('');
}

/* ================= CONFIGURACIÓN DE PUNTOS ================= */
function renderConfigPuntos() {
  const input = document.getElementById('config-puntos-input');
  if (input) input.value = STATE.puntosPorMil;
}

let clienteVentaActual = null; // {dni, nombre, puntos, esNuevo}
let premioSeleccionadoVenta = null;

function onInputClienteVenta() {
  const dni = document.getElementById('venta-cliente-dni').value.trim();
  if (dni.length < DNI_MIN_DIGITOS) {
    clienteVentaActual = null;
    premioSeleccionadoVenta = null;
    renderClienteVenta();
    return;
  }
  const encontrado = buscarClienteEnMemoria(dni);
  if (encontrado) {
    clienteVentaActual = {
      dni,
      nombre: encontrado.nombre || '',
      puntos: puntosVigentes(encontrado),
      esNuevo: false
    };
  } else {
    clienteVentaActual = {
      dni,
      nombre: '',
      puntos: 0,
      esNuevo: true
    };
  }
  premioSeleccionadoVenta = null;
  renderClienteVenta();
}

function pedidoAlcanzaParaPremio(premio) {
  if (premio.tipo !== 'producto_gratis') return true;
  return carrito.some(i => i.prod === premio.prod && i.qty >= premio.cantidadQty);
}

function renderClienteVenta() {
  const wrap = document.getElementById('venta-cliente-resultado');
  if (!clienteVentaActual) {
    wrap.innerHTML = '';
    return;
  }
  const c = clienteVentaActual;
  let html = '';
  if (c.esNuevo) {
    html += `
      <p class="muted" style="margin:4px 0; color:var(--orange-dark); font-weight:600;">Cliente nuevo, se va a crear al confirmar el pedido.</p>
      <input type="text" id="venta-cliente-nombre" autocomplete="off" placeholder="Nombre (opcional)" style="width:100%; box-sizing:border-box; padding:8px; border:1px solid var(--border); border-radius:8px; font-size:14px; background:var(--bg); color:var(--text); margin-bottom:8px;">
    `;
  } else {
    html += `<div class="prod-row"><div class="prod-name" style="flex:1;">${c.nombre || 'Sin nombre'}</div><div class="stock-num" style="color:var(--orange-dark);">${c.puntos} pts</div></div>`;
  }

  const alcanzaPuntos = p => c.puntos >= p.costoPuntos;
  const disponibles = STATE.premios.filter(p => alcanzaPuntos(p) && pedidoAlcanzaParaPremio(p));
  const sinPuntos = STATE.premios.filter(p => !alcanzaPuntos(p));
  const sinCoincidir = STATE.premios.filter(p => alcanzaPuntos(p) && !pedidoAlcanzaParaPremio(p));

  if (STATE.premios.length > 0 && !esModoRepartidor()) {
    html += '<p class="muted" style="font-weight:700; margin:10px 0 6px; font-size:12px; text-transform:uppercase;">Premios disponibles</p>';
    if (disponibles.length === 0) {
      html += '<p class="muted">Ningún premio aplica a este pedido todavía.</p>';
    } else {
      html += disponibles.map(p => {
        const activo = premioSeleccionadoVenta && premioSeleccionadoVenta.id === p.id;
        return `<div class="qty-btn" style="text-align:left; ${activo?'background:var(--orange-soft); border-color:var(--orange);':''}" onclick="seleccionarPremioVenta('${p.id}')">${p.nombre}<span class="p">${p.costoPuntos} pts</span></div>`;
      }).join('');
    }
    if (sinCoincidir.length > 0) {
      html += sinCoincidir.map(p => `<div class="qty-btn" style="text-align:left; opacity:0.45;">${p.nombre}<span class="p">No hay ${STATE.productos[p.prod]?STATE.productos[p.prod].label:''} suficiente en este pedido</span></div>`).join('');
    }
    if (sinPuntos.length > 0) {
      html += sinPuntos.map(p => `<div class="qty-btn" style="text-align:left; opacity:0.45;">${p.nombre}<span class="p">Faltan ${p.costoPuntos - c.puntos} pts</span></div>`).join('');
    }
  }
  wrap.innerHTML = html;
}

function seleccionarPremioVenta(id) {
  if (premioSeleccionadoVenta && premioSeleccionadoVenta.id === id) {
    premioSeleccionadoVenta = null;
  } else {
    premioSeleccionadoVenta = STATE.premios.find(p => p.id === id) || null;
  }
  renderClienteVenta();
}

/* ================= VENTA FLOW ================= */
let envioSeleccionado; // undefined = todavía no se eligió | null = "Sin envío" elegido a propósito | 'cerca' | 'lejos'
let carrito = []; // items que se van a vender ahora mismo (via "Vender ahora" o "Marcar listo")
let pedidoItemsActual = []; // items del pedido de la libreta que se está armando
let pedidoEnvioActual; // mismo criterio que envioSeleccionado
let localidadPedidoActual = null; // 'Tartagal', 'Mosconi' o null (obligatorio elegir uno)

// El botón "Guardar pedido" se habilita recién cuando ya se eligió la localidad.
function actualizarBotonGuardarPedido() {
  const btn = document.getElementById('ped-guardar-btn');
  if (!btn) return;
  btn.disabled = !localidadPedidoActual;
}

function elegirLocalidadPedido(valor) {
  localidadPedidoActual = valor;
  pintarLocalidadPedido();
  actualizarBotonGuardarPedido();
}

function pintarLocalidadPedido() {
  const btnTartagal = document.getElementById('ped-localidad-tartagal');
  const btnMosconi = document.getElementById('ped-localidad-mosconi');
  if (!btnTartagal || !btnMosconi) return;
  btnTartagal.classList.remove('active');
  btnMosconi.classList.remove('active');
  btnTartagal.style.cssText = '';
  btnMosconi.style.cssText = '';
  if (localidadPedidoActual === 'Tartagal') {
    btnTartagal.classList.add('active');
    btnTartagal.style.cssText = 'background:var(--orange-dark); border-color:var(--orange-dark); color:#fff;';
  } else if (localidadPedidoActual === 'Mosconi') {
    btnMosconi.classList.add('active');
    btnMosconi.style.cssText = 'background:var(--orange-dark); border-color:var(--orange-dark); color:#fff;';
  }
}
let pedidoEditId = null; // si no es null, "guardar" actualiza este pedido en vez de crear uno nuevo
let pedidoOrigenId = null; // si la venta que se está confirmando viene de un pedido pendiente, su id
let pedidoClienteVentaAhora = ''; // nombre del cliente para el registro de "Completados hoy"

function stockDisponiblePedido(prod) {
  if (!STATE.controlStock) return Infinity; // sin control de stock: se puede vender sin límite
  const enCarrito = carrito.filter(i => i.prod === prod).reduce((s, i) => s + i.qty, 0);
  const enPedidoActual = pedidoItemsActual.filter(i => i.prod === prod).reduce((s, i) => s + i.qty, 0);
  const enPedidosPendientes = STATE.pedidos
    .filter(p => p.estado === 'pendiente' && p.id !== pedidoEditId)
    .reduce((s, p) => s + (p.items || []).filter(i => i.prod === prod).reduce((s2, i) => s2 + i.qty, 0), 0);
  return (STATE.stock[prod] || 0) - enCarrito - enPedidoActual - enPedidosPendientes;
}

function iniciarVenta(prod, optKey, customOpt) {
  const producto = STATE.productos[prod];
  if (!producto) {
    showToast('Ese producto ya no existe');
    return;
  }
  const opt = customOpt || (producto.variantes || []).find(o => o.key === optKey);
  if (!opt) {
    showToast('No se encontró esa opción de venta');
    return;
  }
  const disponible = stockDisponiblePedido(prod);
  if (disponible < opt.qty) {
    showToast('No hay suficiente stock de ' + producto.label + ' (' + fmtCantidad(prod, disponible) + ' disponibles)');
    return;
  }
  const precio = customOpt ? customOpt.monto : precioFor(prod, optKey);
  if (!precio || precio <= 0) {
    showToast('Falta cargar el precio de ' + producto.label + ' en Precios');
    return;
  }
  pedidoItemsActual.push({
    prod,
    optKey,
    qty: opt.qty,
    label: opt.label,
    monto: precio
  });
  renderPedidoItems();
  showToastExito('Agregado: ' + producto.label + ' - ' + opt.label);
}

/* ================= LIBRETA DE PEDIDOS ================= */
function abrirPedidoForm(editId) {
  pedidoEditId = editId || null;
  document.getElementById('pedido-form-title').textContent = editId ? 'Editar pedido' : 'Nuevo pedido';
  document.getElementById('ped-guardar-btn').textContent = editId ? 'Guardar cambios' : 'Guardar pedido';

  if (editId) {
    const pedido = STATE.pedidos.find(p => p.id === editId);
    if (!pedido) return;
    document.getElementById('ped-cliente').value = (pedido.cliente && pedido.cliente.toLowerCase() !== 'sin nombre') ? pedido.cliente : '';
    document.getElementById('ped-direccion').value = pedido.direccion || '';
    pedidoItemsActual = (pedido.items || []).map(i => ({ ...i
    }));
    pedidoEnvioActual = pedido.envio;
    localidadPedidoActual = pedido.localidad || null;
  } else {
    document.getElementById('ped-cliente').value = '';
    document.getElementById('ped-direccion').value = '';
    pedidoItemsActual = [];
    pedidoEnvioActual = undefined;
    localidadPedidoActual = null;
  }
  pintarLocalidadPedido();
  actualizarBotonGuardarPedido();
  renderPedidoItems();
  renderPedidoEnvioOpts();
  actualizarVisibilidadDireccion();
  // El cliente se escribe a mano y es obligatorio (no se sugieren nombres).
  document.getElementById('ped-cliente').style.borderColor = '';
  mostrarOverlay('overlay-pedido-form');
}

// La ubicación solo tiene sentido si el pedido lleva envío.
function actualizarVisibilidadDireccion() {
  const conEnvio = !!pedidoEnvioActual;
  document.getElementById('ped-direccion-wrap').style.display = conEnvio ? 'block' : 'none';
}

function renderPedidoItems() {
  const wrap = document.getElementById('ped-items-lista');
  if (pedidoItemsActual.length === 0) {
    wrap.innerHTML = '<div class="empty">Todavía no agregaste productos.</div>';
  } else {
    wrap.innerHTML = pedidoItemsActual.map((item, idx) => `
      <div class="prod-row">
        <div class="prod-icon">${prodIconHtml(item.prod)}</div>
        <div style="flex:1;"><div class="prod-name">${STATE.productos[item.prod]?STATE.productos[item.prod].label:item.prod}</div><div class="unit-tag">${item.label}</div></div>
        <div class="stock-num">${fmtMoney(item.monto)}</div>
        <button class="btn btn-sm btn-ghost" style="padding:6px 10px;" onclick="quitarDePedidoActual(${idx})">✕</button>
      </div>
    `).join('');
  }
  actualizarTotalPedidoForm();
}

function quitarDePedidoActual(idx) {
  pedidoItemsActual.splice(idx, 1);
  renderPedidoItems();
}

function renderPedidoEnvioOpts() {
  const wrap = document.getElementById('ped-envio-opts');
  const opts = [{
      key: null,
      label: 'Sin envío',
      precio: 0
    },
    {
      key: 'cerca',
      label: 'Envío cerca',
      precio: (STATE.precios.envio && STATE.precios.envio.cerca) || 0
    },
    {
      key: 'lejos',
      label: 'Envío lejos',
      precio: (STATE.precios.envio && STATE.precios.envio.lejos) || 0
    },
  ];
  wrap.innerHTML = opts.map(o => {
    const active = pedidoEnvioActual === o.key;
    return `<div class="qty-btn" style="${active?'background:var(--orange-soft); border-color:var(--orange);':''}" onclick="seleccionarEnvioPedido(${o.key?`'${o.key}'`:'null'})">${o.label}${o.precio? `<span class="p">${fmtMoney(o.precio)}</span>`:''}</div>`;
  }).join('');
}

function seleccionarEnvioPedido(key) {
  pedidoEnvioActual = key;
  renderPedidoEnvioOpts();
  actualizarTotalPedidoForm();
  actualizarVisibilidadDireccion();
}

// El envío elegido tiene que reflejarse al toque en el total mostrado en el
// formulario, no recién después de guardar o vender.
function actualizarTotalPedidoForm() {
  const subtotal = pedidoItemsActual.reduce((s, i) => s + i.monto, 0);
  const envioMonto = pedidoEnvioActual ? ((STATE.precios.envio && STATE.precios.envio[pedidoEnvioActual]) || 0) : 0;
  document.getElementById('ped-total').textContent = fmtMoney(subtotal + envioMonto);
}

function validarPedidoForm() {
  const clienteInput = document.getElementById('ped-cliente');
  if (!clienteInput.value.trim()) {
    clienteInput.style.borderColor = 'var(--red)';
    showToast('Escribí el nombre del cliente');
    clienteInput.focus();
    return false;
  }
  clienteInput.style.borderColor = '';
  if (pedidoItemsActual.length === 0) {
    showToast('Agregá al menos un producto al pedido');
    return false;
  }
  if (typeof pedidoEnvioActual === 'undefined') {
    showToast('Elegí una opción de envío (o "Sin envío") antes de continuar');
    return false;
  }
  return true;
}

let guardandoPedido = false; // evita que tocar "Guardar pedido" varias veces seguidas duplique el pedido

async function guardarPedido() {
  if (guardandoPedido) return;
  if (!validarPedidoForm()) return;
  if (!localidadPedidoActual) {
    showToast('Elegí la localidad');
    return;
  }
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }
  guardandoPedido = true;
  const cliente = document.getElementById('ped-cliente').value.trim() || 'Sin nombre';
  const direccion = document.getElementById('ped-direccion').value.trim();
  const esEdicion = !!pedidoEditId;
  // Capturamos todo ANTES de limpiar el formulario, para no mandar a
  // Firebase datos ya vacíos.
  const idAEditar = pedidoEditId;
  const itemsAGuardar = pedidoItemsActual;
  const envioAGuardar = pedidoEnvioActual ?? null;
  const localidadAGuardar = localidadPedidoActual;

  // Cerramos el formulario sin esperar a la nube. El éxito y la notificación
  // se emiten solo después de confirmar la escritura.
  cerrarModal('overlay-pedido-form');
  showToast(navigator.onLine ? 'Guardando pedido…' : 'Pedido pendiente de sincronización');

  pedidoItemsActual = [];
  pedidoEnvioActual = undefined;
  pedidoEditId = null;
  guardandoPedido = false;

  try {
    if (esEdicion) {
      await db.collection('doldichipa_pedidos').doc(idAEditar).update({
        cliente,
        items: itemsAGuardar,
        envio: envioAGuardar,
        direccion,
        localidad: localidadAGuardar || null
      });
    } else {
      await db.collection('doldichipa_pedidos').add({
        cliente,
        items: itemsAGuardar,
        envio: envioAGuardar,
        direccion,
        localidad: localidadAGuardar || null,
        estado: 'pendiente',
        creadoTs: Date.now()
      });
    }
    showToastExito(esEdicion ? 'Pedido actualizado' : 'Pedido guardado');
    if (!esEdicion && navigator.onLine) notificarPedidoNuevo({ cliente, items: itemsAGuardar });
  } catch (e) {
    showToast('⚠️ Este pedido no llegó a guardarse en la nube, revisalo');
  }
}

// Vender un pedido ahora mismo: reusa la misma pantalla de checkout que ya
// tiene fecha/hora, cliente con puntos y premios — solo cambia de dónde
// vienen los ítems.
function resumenItemsPedido(items) {
  return (items || []).map(i => i.label + ' de ' + (STATE.productos[i.prod] ? STATE.productos[i.prod].label : i.prod)).join(', ');
}

function ubicacionHref(direccion) {
  if (!direccion) return null;
  const txt = direccion.trim();
  if (!txt) return null;
  return /^https?:\/\//i.test(txt) ? txt : ('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(txt));
}

// Mapa embebido (sin salir de la app). Si el link tiene coordenadas (como los
// que manda WhatsApp al compartir ubicación), las usa directo; si no, usa el
// texto tal cual (funciona también con direcciones escritas a mano).
function ubicacionEmbedSrc(direccion) {
  if (!direccion) return null;
  const txt = direccion.trim();
  if (!txt) return null;
  const matchLatLng = txt.match(/(-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)/);
  const query = matchLatLng ? (matchLatLng[1] + ',' + matchLatLng[2]) : txt;
  return 'https://maps.google.com/maps?q=' + encodeURIComponent(query) + '&z=15&output=embed';
}

// Muestra la cantidad EXACTA a producir, sin perder las unidades sueltas
// en el redondeo (fmtCantidad normal redondea a la media docena más
// cercana, lo cual esconde una factura suelta de más). Acá se desglosa
// en "X docenas y N unidades" cuando hace falta.
function fmtCantidadProduccion(prod, qtyDocenas) {
  const p = STATE.productos[prod];
  if (!p || p.unit !== 'docenas') return fmtCantidad(prod, qtyDocenas);
  const porDocena = unidadesPorDocena(prod) || 12;
  let docenasEnteras = Math.floor(qtyDocenas + 1e-9);
  let resto = qtyDocenas - docenasEnteras;
  let unidadesSueltas = Math.round(resto * porDocena);
  if (unidadesSueltas >= porDocena) {
    docenasEnteras++;
    unidadesSueltas = 0;
  }
  // Si lo que sobra es media docena o más, se muestra como "½ docena" (como
  // ya se hace en el resto de la app), y lo que quede arriba de eso como
  // unidades sueltas — para no perder ninguna factura/chipá en el camino.
  let esMedia = false;
  if (unidadesSueltas >= porDocena / 2) {
    esMedia = true;
    unidadesSueltas -= porDocena / 2;
  }
  const partes = [];
  const totalDocenas = docenasEnteras + (esMedia ? 0.5 : 0);
  if (totalDocenas > 0) partes.push(fmtNumCorto(totalDocenas) + (totalDocenas <= 1 ? ' docena' : ' docenas'));
  if (unidadesSueltas > 0) partes.push(unidadesSueltas + (unidadesSueltas === 1 ? ' unidad' : ' unidades'));
  return partes.length ? partes.join(' y ') : '0 unidades';
}


// TODOS los pedidos en espera juntos — así de un vistazo sabés cuánto
// tenés que hacer antes de largarte a cocinar, sin sumar a mano.
function renderResumenProduccion() {
  const card = document.getElementById('resumen-produccion-card');
  const wrap = document.getElementById('resumen-produccion-lista');
  if (!card || !wrap) return;

  const pendientes = STATE.pedidos.filter(p => p.estado === 'pendiente');
  const sumaPorProducto = {};
  pendientes.forEach(p => {
    (p.items || []).forEach(item => {
      sumaPorProducto[item.prod] = (sumaPorProducto[item.prod] || 0) + (item.qty || 0);
    });
  });

  const productosConCantidad = productosOrdenados().filter(prod => sumaPorProducto[prod] > 0);

  if (productosConCantidad.length === 0) {
    card.style.display = 'none';
    return;
  }
  card.style.display = 'block';
  wrap.innerHTML = productosConCantidad.map(prod => {
    const p = STATE.productos[prod];
    return `<div class="prod-row">
      <div class="prod-icon">${prodIconHtml(prod)}</div>
      <div class="prod-name" style="flex:1;">${p.label}</div>
      <span class="qty-pill">${fmtCantidadProduccion(prod, sumaPorProducto[prod])}</span>
    </div>`;
  }).join('');
}

function renderPedidos() {
  renderResumenProduccion();
  const pendientes = STATE.pedidos.filter(p => p.estado === 'pendiente').sort((a, b) => a.creadoTs - b.creadoTs);
  const wrap = document.getElementById('pedidos-lista');
  if (pendientes.length === 0) {
    wrap.innerHTML = '<div class="empty">No hay pedidos en espera.</div>';
  } else {
    wrap.innerHTML = pendientes.map((p, idx) => {
      const subtotal = (p.items || []).reduce((s, i) => s + i.monto, 0) + (p.envio ? ((STATE.precios.envio && STATE.precios.envio[p.envio]) || 0) : 0);
      const esPrimero = idx === 0;
      const href = ubicacionHref(p.direccion);
      const embedSrc = ubicacionEmbedSrc(p.direccion);
      const tagLocalidad = p.localidad ? `<span class="tag-local">${p.localidad}</span>` : '';
      return `<div class="pedido-card ${esPrimero?'primero':''}">
        <div class="pedido-card-top">
          <div class="pedido-card-info">
            <div class="pedido-card-badges">
              ${esPrimero ? '<span class="tag-sigue">SIGUE ESTE</span>' : `<span class="muted" style="font-size:12px; font-weight:700;">#${idx+1}</span>`}
              <div class="prod-name">${p.cliente}</div>
              ${tagLocalidad}
            </div>
            <div class="unit-tag" style="white-space:normal;">${resumenItemsPedido(p.items)}${p.envio ? ' + envío ' + p.envio : ''}</div>
            <div class="stock-num" style="margin-top:6px; font-size:16px;">${fmtMoney(subtotal)}</div>
          </div>
          <button class="btn btn-sm btn-green" style="flex-shrink:0;" onclick="marcarListoDesdePedido('${p.id}')">Marcar listo</button>
        </div>
        ${embedSrc ? `<iframe class="pedido-card-mapa" src="${embedSrc}" height="150" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>` : ''}
        ${href ? `<a href="${href}" target="_blank" rel="noopener" class="btn btn-sm btn-gold btn-block" style="display:flex; align-items:center; justify-content:center; gap:6px; margin-top:10px; text-decoration:none;">📍 Cómo llegar</a>` : ''}
        <div class="pedido-card-footer solo-dueno">
          <a href="javascript:void(0)" onclick="abrirPedidoForm('${p.id}')">Editar</a>
          <a href="javascript:void(0)" onclick="eliminarPedidoUI('${p.id}')">Eliminar</a>
        </div>
      </div>`;
    }).join('');
  }

  const hoyInicio = new Date();
  hoyInicio.setHours(0, 0, 0, 0);
  const listosHoy = STATE.pedidos
    .filter(p => p.estado === 'listo' && p.listoTs >= hoyInicio.getTime())
    .sort((a, b) => b.listoTs - a.listoTs);
  const wrapListos = document.getElementById('pedidos-listos-lista');
  if (listosHoy.length === 0) {
    wrapListos.innerHTML = '<div class="empty">Todavía no marcaste ningún pedido como listo hoy.</div>';
  } else {
    wrapListos.innerHTML = listosHoy.map(p => `
      <div class="venta-item">
        <div style="flex:1;"><div class="p">${p.cliente}${p.localidad ? ` <span style="background:var(--orange-soft); color:var(--orange-dark); font-size:11px; font-weight:700; padding:2px 8px; border-radius:20px;">${p.localidad}</span>` : ''}</div><div class="t">${resumenItemsPedido(p.items)}</div></div>
      </div>
    `).join('');
  }
}

// Marcar un pedido en espera como "listo" ahora pasa por la misma pantalla
// de checkout que "Vender ahora" (para poder elegir fecha, cliente/puntos, etc.)
function marcarListoDesdePedido(id) {
  const pedido = STATE.pedidos.find(p => p.id === id);
  if (!pedido) return;
  carrito = (pedido.items || []).map(i => ({ ...i
  }));
  pedidoOrigenId = id;
  pedidoClienteVentaAhora = pedido.cliente;
  // El envío ya se eligió cuando se anotó el pedido — acá no se vuelve a pedir.
  envioSeleccionado = (typeof pedido.envio === 'undefined') ? null : pedido.envio;
  abrirFinalizarPedido();

  // Si el pedido ya tenía Localidad cargada (de cuando se anotó en "Nuevo
  // pedido"), se respeta acá sin volver a preguntar. El "¿Ya te pagó?" en
  // cambio siempre se pregunta acá, nunca en "Nuevo pedido".
  localidadVentaActual = pedido.localidad || null;
  pintarLocalidadVenta();
  document.getElementById('bloque-localidad-venta').style.display = pedido.localidad ? 'none' : 'block';
}

function eliminarPedidoUI(id) {
  const pedido = STATE.pedidos.find(p => p.id === id);
  confirmarAccion(
    'Eliminar pedido de ' + (pedido ? pedido.cliente : ''),
    'No se puede deshacer.',
    () => eliminarPedidoConfirmado(id)
  );
}

async function eliminarPedidoConfirmado(id) {
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }
  try {
    await db.collection('doldichipa_pedidos').doc(id).delete();
    showToastExito('Pedido eliminado');
  } catch (e) {
    showToast('No se pudo eliminar el pedido');
  }
}

function toDatetimeLocalValue(d) {
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function abrirFinalizarPedido() {
  if (carrito.length === 0) return;
  clienteVentaActual = null;
  premioSeleccionadoVenta = null;
  document.getElementById('venta-cliente-dni').value = '';
  document.getElementById('venta-cliente-resultado').innerHTML = '';
  document.getElementById('venta-fecha-hora').value = toDatetimeLocalValue(new Date());
  document.getElementById('venta-fecha-wrap').style.display = 'none';
  document.getElementById('venta-fecha-toggle').style.display = 'block';
  pagoVentaActual = null;
  document.getElementById('pago-venta-pagado').classList.remove('active');
  document.getElementById('pago-venta-debe').classList.remove('active');
  document.getElementById('pago-venta-pagado').style.cssText = '';
  document.getElementById('pago-venta-debe').style.cssText = '';
  document.getElementById('btn-confirmar-pedido').disabled = true;
  localidadVentaActual = null;
  document.getElementById('localidad-venta-tartagal').classList.remove('active');
  document.getElementById('localidad-venta-mosconi').classList.remove('active');
  document.getElementById('localidad-venta-tartagal').style.cssText = '';
  document.getElementById('localidad-venta-mosconi').style.cssText = '';
  // Por defecto se muestran las dos preguntas (caso "Vender ahora" directo).
  // Si viene de un pedido que ya las tenía cargadas, marcarListoDesdePedido
  // las esconde después de esto.
  document.getElementById('bloque-pago-venta').style.display = 'block';
  document.getElementById('bloque-localidad-venta').style.display = 'block';
  mostrarOverlay('overlay-confirm');
}

// La fecha está escondida por defecto (casi siempre es "ahora"); este link
// la muestra solo si de verdad hace falta cargar una venta de otro día.
function mostrarFechaVenta() {
  document.getElementById('venta-fecha-wrap').style.display = 'block';
  document.getElementById('venta-fecha-toggle').style.display = 'none';
}

function aplicarDescuentoAItems(items, descuentoTotal) {
  let restante = descuentoTotal;
  for (let i = items.length - 1; i >= 0 && restante > 0; i--) {
    const aplicar = Math.min(items[i].monto, restante);
    items[i].monto -= aplicar;
    restante -= aplicar;
  }
  return items;
}

let confirmandoVenta = false; // evita duplicar la venta si se toca "Confirmar pedido" varias veces seguidas
let pagoVentaActual = null; // 'pagado' o 'debe' — null hasta que el usuario elige uno

function elegirPagoVenta(valor) {
  pagoVentaActual = valor;
  pintarPagoVenta();
  const btnConfirmar = document.getElementById('btn-confirmar-pedido');
  if (btnConfirmar) btnConfirmar.disabled = false;
}

function pintarPagoVenta() {
  const btnPagado = document.getElementById('pago-venta-pagado');
  const btnDebe = document.getElementById('pago-venta-debe');
  // Se resetean los dos y después se pinta solo el elegido, para que nunca
  // queden los dos coloreados a la vez.
  btnPagado.classList.remove('active');
  btnDebe.classList.remove('active');
  btnPagado.style.cssText = '';
  btnDebe.style.cssText = '';
  if (pagoVentaActual === 'pagado') {
    btnPagado.classList.add('active');
    btnPagado.style.cssText = 'background:var(--green); border-color:var(--green); color:#fff;';
  } else if (pagoVentaActual === 'debe') {
    btnDebe.classList.add('active');
    btnDebe.style.cssText = 'background:var(--red); border-color:var(--red); color:#fff;';
  }
}

let localidadVentaActual = null; // 'Tartagal', 'Mosconi' o null (es opcional)

function elegirLocalidadVenta(valor) {
  // Tocar la misma otra vez la deselecciona (es opcional, puede quedar sin elegir).
  localidadVentaActual = (localidadVentaActual === valor) ? null : valor;
  pintarLocalidadVenta();
}

function pintarLocalidadVenta() {
  const btnTartagal = document.getElementById('localidad-venta-tartagal');
  const btnMosconi = document.getElementById('localidad-venta-mosconi');
  btnTartagal.classList.remove('active');
  btnMosconi.classList.remove('active');
  btnTartagal.style.cssText = '';
  btnMosconi.style.cssText = '';
  if (localidadVentaActual === 'Tartagal') {
    btnTartagal.classList.add('active');
    btnTartagal.style.cssText = 'background:var(--orange-dark); border-color:var(--orange-dark); color:#fff;';
  } else if (localidadVentaActual === 'Mosconi') {
    btnMosconi.classList.add('active');
    btnMosconi.style.cssText = 'background:var(--orange-dark); border-color:var(--orange-dark); color:#fff;';
  }
}

async function confirmarVenta() {
  if (!navigator.onLine) { showToast("Sin conexión: guardá el pedido y finalizalo al volver internet."); return; }
  if (confirmandoVenta) return;
  if (carrito.length === 0) return;
  if (!pagoVentaActual) {
    showToast('Elegí si el pedido está Pagado o si Debe');
    return;
  }
  if (typeof envioSeleccionado === 'undefined') {
    showToast('Elegí una opción de envío (o "Sin envío") antes de confirmar');
    return;
  }
  if (!db) {
    showToast('No está conectado a la nube (menú → Configuración)');
    return;
  }
  confirmandoVenta = true;
  try {
    await confirmarVentaInterno();
  } finally {
    confirmandoVenta = false;
  }
}

async function confirmarVentaInterno() {
  // Chequeo de seguridad: que el premio elegido siga siendo válido para este cliente
  if (premioSeleccionadoVenta && clienteVentaActual && clienteVentaActual.puntos < premioSeleccionadoVenta.costoPuntos) {
    showToast('Ese cliente ya no tiene puntos suficientes para ese premio');
    return;
  }

  const subtotalOriginal = carrito.reduce((s, i) => s + i.monto, 0);
  let envioMonto = envioSeleccionado ? (STATE.precios.envio[envioSeleccionado] || 0) : 0;

  // Armar la lista final de ítems a guardar (agrega el producto gratis si corresponde)
  let items = carrito.map(i => ({
    ...i
  }));

  if (premioSeleccionadoVenta) {
    if (premioSeleccionadoVenta.tipo === 'envio_gratis') {
      envioMonto = 0;
    } else if (premioSeleccionadoVenta.tipo === 'descuento_pct') {
      const descuento = Math.round(subtotalOriginal * premioSeleccionadoVenta.valor / 100);
      aplicarDescuentoAItems(items, descuento);
    } else if (premioSeleccionadoVenta.tipo === 'descuento_monto') {
      aplicarDescuentoAItems(items, Math.min(premioSeleccionadoVenta.valor, subtotalOriginal));
    } else if (premioSeleccionadoVenta.tipo === 'producto_gratis') {
      // Busca un ítem YA escaneado en este pedido que coincida en producto y
      // tenga cantidad suficiente, y le descuenta el valor de esa parte.
      // No agrega ninguna bolsita nueva: la que ya está en el pedido pasa a
      // costar menos (o nada), coincidiendo con lo que de verdad se entrega.
      const objetivo = items.find(it => it.prod === premioSeleccionadoVenta.prod && it.qty >= premioSeleccionadoVenta.cantidadQty);
      if (!objetivo) {
        showToast('Ese premio no aplica a este pedido (no coincide con lo escaneado)');
        return;
      }
      const valorGratis = precioFor(premioSeleccionadoVenta.prod, premioSeleccionadoVenta.cantidadKey);
      objetivo.monto = Math.max(0, objetivo.monto - valorGratis);
      objetivo.label += ' (parte canjeada: ' + premioSeleccionadoVenta.cantidadLabel + ' gratis)';
    }
  }

  // El stock se descuenta siempre (el producto ya salió, lo hayan pagado o
  // no). La caja, en cambio, solo se toca si ya está pagado (ver más abajo).
  const pagadoVenta = pagoVentaActual !== 'debe';
  if (STATE.controlStock) {
    items.forEach(item => {
      STATE.stock[item.prod] = Math.max(0, (STATE.stock[item.prod] || 0) - item.qty);
    });
  }

  // El envío se suma una sola vez, en el último ítem, para no cobrarlo varias veces.
  let tsElegido = Date.now();
  const fechaInput = document.getElementById('venta-fecha-hora');
  if (fechaInput && fechaInput.value) {
    const parsed = new Date(fechaInput.value);
    if (!isNaN(parsed.getTime())) tsElegido = parsed.getTime();
  }

  // Nombre a mostrar en "Debe" si esta venta queda pendiente de cobro.
  let clienteNombreVenta = pedidoClienteVentaAhora || '';
  if (!clienteNombreVenta && clienteVentaActual) {
    if (clienteVentaActual.esNuevo) {
      const nombreInputTmp = document.getElementById('venta-cliente-nombre');
      clienteNombreVenta = nombreInputTmp ? nombreInputTmp.value.trim() : '';
    } else {
      clienteNombreVenta = clienteVentaActual.nombre || '';
    }
  }

  const ventaPromises = items.map((item, i) => {
    const esUltimo = i === items.length - 1;
    return addVenta({
      ts: tsElegido,
      prod: item.prod,
      optKey: item.optKey,
      qty: item.qty,
      qtyLabel: item.label,
      monto: item.monto + (esUltimo ? envioMonto : 0),
      envio: esUltimo ? envioSeleccionado : null,
      pedidoId: pedidoOrigenId,
      pagado: pagadoVenta,
      stockDescontado: !!STATE.controlStock,
      cajaAcreditada: pagadoVenta,
      clienteNombre: clienteNombreVenta || null,
      localidad: localidadVentaActual || null
    });
  });

  const promesas = [...(STATE.controlStock ? [saveStock()] : []), ...ventaPromises];

  // Sumar el total de esta venta a la caja SOLO si ya está pagada. Si quedó
  // "Debe", esa plata todavía no la tenés en la mano: se suma recién cuando
  // se marque como pagada (ver tacharVenta).
  const totalVenta = items.reduce((s, i) => s + i.monto, 0) + envioMonto;
  if (pagadoVenta) {
    STATE.caja.total = (STATE.caja.total || 0) + totalVenta;
    promesas.push(saveCaja(totalVenta));
  }

  // Si hay un cliente cargado, sumar/descontar sus puntos también en paralelo
  if (clienteVentaActual) {
    const puntosGanados = Math.floor(subtotalOriginal / 1000) * (STATE.puntosPorMil || 1);
    const nuevosPuntos = Math.max(0, clienteVentaActual.puntos - (premioSeleccionadoVenta ? premioSeleccionadoVenta.costoPuntos : 0) + puntosGanados);
    const datosCliente = {
      puntos: nuevosPuntos,
      ultimaCompra: Date.now()
    };
    if (clienteVentaActual.esNuevo) {
      datosCliente.creado = Date.now();
      const nombreInput = document.getElementById('venta-cliente-nombre');
      datosCliente.nombre = nombreInput ? nombreInput.value.trim() : '';
    } else if (clienteVentaActual.nombre) {
      datosCliente.nombre = clienteVentaActual.nombre;
    }
    promesas.push(guardarCliente(clienteVentaActual.dni, datosCliente));
  }

  // Actualizamos la pantalla YA MISMO, sin esperar la confirmación de
  // Firebase (eso es lo que antes generaba ese segundo de espera). El
  // guardado real se sigue mandando en paralelo, en segundo plano; si algo
  // falla, se avisa más abajo con un cartel.
  const total = items.reduce((s, i) => s + i.monto, 0) + envioMonto;
  cerrarModal('overlay-confirm');
  if (!pagadoVenta) {
    showToast('⏳ Pedido registrado como DEBE · ' + fmtMoney(total) + (premioSeleccionadoVenta ? ' · Premio aplicado: ' + premioSeleccionadoVenta.nombre : ''));
  }

  // Dejar rastro en la libreta de pedidos (para "Completados hoy"): si esta
  // venta venía de un pedido en espera, se marca ese mismo como listo; si
  // fue una venta directa ("Vender ahora"), se crea un registro nuevo.
  const registroPedido = {
    cliente: pedidoClienteVentaAhora || 'Sin nombre',
    items,
    envio: envioSeleccionado,
    estado: 'listo',
    listoTs: tsElegido,
    localidad: localidadVentaActual || null
  };
  if (db) {
    if (pedidoOrigenId) {
      db.collection('doldichipa_pedidos').doc(pedidoOrigenId).update(registroPedido).catch(() => {});
    } else {
      db.collection('doldichipa_pedidos').add({
        ...registroPedido,
        creadoTs: tsElegido
      }).catch(() => {});
    }
  }
  pedidoOrigenId = null;
  pedidoClienteVentaAhora = '';

  carrito = [];
  envioSeleccionado = undefined;
  clienteVentaActual = null;
  premioSeleccionadoVenta = null;

  programarVistas('stock','ventas','caja','pedidos','debe','inicio','mas');

  // Recién ahora esperamos que las escrituras terminen de viajar a Firebase,
  // pero ya en segundo plano (el usuario no lo ve). Si alguna falla de
  // verdad (por ejemplo, se cortó internet en ese instante), avisamos.
  Promise.all(promesas).then(resultados => {
    const okStock = resultados[0];
    const okResto = resultados.slice(1).every(Boolean);
    if (!okStock || !okResto) {
      showToast('⚠️ Este pedido no llegó a guardarse bien en la nube, revisalo');
    }
  });
}

/* ================= CARGA FLOW ================= */
/* ================= STOCK: agregar / corregir / vaciar (todo junto) ================= */
let editarStockProd = null;

// El stock se reemplaza: lo que se escribe pasa a ser la cantidad que hay.
function abrirEditarStock(prod) {
  editarStockProd = prod;
  const p = STATE.productos[prod];
  if (!p) return;
  document.getElementById('editar-stock-title').textContent = p.label;
  document.getElementById('stock-actual').textContent = p.unit;
  const input = document.getElementById('stock-cant');
  input.value = STATE.stock[prod] || 0; // queda escrito el número de hoy; se cambia y listo
  input.style.borderColor = '';
  mostrarOverlay('overlay-editar-stock');
}

async function guardarStock() {
  const input = document.getElementById('stock-cant');
  const raw = input.value.trim();
  const val = Number(raw);
  if (raw === '' || isNaN(val) || val < 0) {
    input.style.borderColor = 'var(--red)';
    showToast('Escribí la cantidad que hay');
    return;
  }
  input.style.borderColor = '';
  STATE.stock[editarStockProd] = val;
  cerrarModal('overlay-editar-stock');
  renderStock();
  renderVender();
  const ok = await saveStock();
  if (!ok) showToast('⚠️ El stock no llegó a guardarse en la nube, revisalo');
}

/* ================= REINICIAR SISTEMA ================= */
function abrirReiniciarSistema() {
  closeDrawer();
  mostrarOverlay('overlay-reset');
}
async function borrarColeccion(nombre) {
  let snap = await db.collection(nombre).get();
  let docs = snap.docs;
  while (docs.length) {
    const chunk = docs.splice(0, 400);
    const batch = db.batch();
    chunk.forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
}
async function confirmarReinicio() {
  if (!db) {
    showToast('Primero conectá la nube (menú → Configuración)');
    return;
  }
  try {
    await db.collection('doldichipa').doc('stock').set({});
    await db.collection('doldichipa').doc('caja').set({
      total: 0
    });
    await borrarColeccion('doldichipa_ventas');
    await borrarColeccion('doldichipa_remis');
    await borrarColeccion('doldichipa_pedidos');
    cerrarModal('overlay-reset');
    showToast('Sistema reiniciado. Todo en cero.');
    irATab('stock');
  } catch (e) {
    showToast('No se pudo reiniciar, revisá la conexión');
  }
}

function abrirElegirProducto() {
  const wrap = document.getElementById('elegir-producto-lista');
  const ids = productosOrdenados();
  if (ids.length === 0) {
    wrap.innerHTML = '<div class="empty">Todavía no cargaste productos. Andá a Productos → + Nuevo producto.</div>';
  } else {
    wrap.innerHTML = ids.map(id => {
      const p = STATE.productos[id];
      return `<div class="prod-row" style="cursor:pointer;" onclick="cerrarModal('overlay-elegir-producto'); abrirSelectorCantidad('${id}')">
        <div class="prod-icon">${prodIconHtml(id)}</div>
        <div style="flex:1;" class="prod-name">${p.label}</div>
        <svg class="chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6l6 6-6 6"/></svg>
      </div>`;
    }).join('');
  }
  mostrarOverlay('overlay-elegir-producto');
}

let libreQtyProd = null;
let libreQtyActual = 1;
let libreQtyModo = 'libre'; // 'libre' | 'suelta' | 'variante'
let libreQtyVarianteKey = null; // solo cuando el modo es 'variante'

function abrirSelectorCantidad(prod) {
  const p = STATE.productos[prod];
  if (!p) {
    showToast('Ese producto ya no existe');
    return;
  }
  document.getElementById('qty-title').innerHTML = `<span style="display:inline-flex; align-items:center; gap:8px; vertical-align:middle;">${prodIconHtml(prod,20)} ${p.label} — elegí la cantidad</span>`;
  document.getElementById('qty-stock').textContent = STATE.controlStock ? 'Stock disponible: ' + fmtCantidad(prod, stockDisponiblePedido(prod)) : '';
  const wrap = document.getElementById('qty-options');
  wrap.innerHTML = '';

  if (p.pricingMode === 'libre') {
    // Cantidad libre con +/-
    abrirContadorCantidad(prod, 'libre');
  } else {
    (p.variantes || []).forEach(o => {
      const btn = document.createElement('div');
      btn.className = 'qty-btn';
      btn.style.textAlign = 'left';
      btn.innerHTML = `${o.label} <span class="p">${fmtMoney(precioFor(prod,o.key))}</span>`;
      // Cada opción (media docena, docena, etc.) tiene su propio contador
      // +/-, para poder pedir "3 docenas" de una sola vez sin repetir el
      // paso de agregar producto tres veces.
      btn.onclick = () => abrirContadorCantidad(prod, 'variante', o.key);
      wrap.appendChild(btn);
    });
    // Si el producto tiene precio por unidad suelta cargado, agregar la
    // opción de vender sueltas (para cuando quedan piezas sin completar
    // una docena/media docena entera).
    const precioSuelta = (STATE.precios[prod] && STATE.precios[prod].suelta) || 0;
    if (precioSuelta > 0) {
      const btnSuelta = document.createElement('div');
      btnSuelta.className = 'qty-btn';
      btnSuelta.style.textAlign = 'left';
      btnSuelta.innerHTML = `Vender sueltas <span class="p">${fmtMoney(precioSuelta)} c/u</span>`;
      btnSuelta.onclick = () => abrirContadorCantidad(prod, 'suelta');
      wrap.appendChild(btnSuelta);
    }
  }
  mostrarOverlay('overlay-qty');
}

// Contador +/- reutilizado para: productos "por unidad", venta de unidades
// sueltas de un producto por docena, y para pedir varias docenas/medias
// docenas de una sola vez.
function abrirContadorCantidad(prod, modo, varianteKey) {
  libreQtyProd = prod;
  libreQtyActual = 1;
  libreQtyModo = modo;
  libreQtyVarianteKey = varianteKey || null;
  const wrap = document.getElementById('qty-options');
  wrap.innerHTML = `
    <div style="display:flex; align-items:center; justify-content:center; gap:24px; padding:14px 0 6px;">
      <button class="btn btn-gold" style="width:52px; height:52px; border-radius:50%; font-size:26px; padding:0; line-height:1;" onclick="cambiarCantidadLibre(-1)">−</button>
      <div style="font-size:34px; font-weight:800; min-width:56px; text-align:center;" id="libre-qty-display">1</div>
      <button class="btn btn-gold" style="width:52px; height:52px; border-radius:50%; font-size:26px; padding:0; line-height:1;" onclick="cambiarCantidadLibre(1)">+</button>
    </div>
    <p class="muted" style="text-align:center; margin:4px 0 14px;" id="libre-qty-precio">$0</p>
    <button class="btn btn-green btn-block" onclick="confirmarCantidadLibre()">Continuar</button>
  `;
  actualizarDisplayLibre();
}

// Cuántas "unidades sueltas" entran en una docena, para poder descontar
// del stock (que se lleva en docenas) correctamente.
function unidadesPorDocena(prod) {
  return 12;
}

// Cuántas docenas-equivalentes representa 1 unidad de cantidad actual,
// según el modo (para chequear stock disponible).
function qtyDocenasPorUnidad(prod) {
  if (libreQtyModo === 'suelta') return 1 / unidadesPorDocena(prod);
  if (libreQtyModo === 'variante') {
    const p = STATE.productos[prod];
    const variante = (p.variantes || []).find(v => v.key === libreQtyVarianteKey);
    return variante ? variante.qty : 1;
  }
  return 1; // 'libre'
}

function precioPorUnidadActual(prod) {
  if (libreQtyModo === 'suelta') return (STATE.precios[prod] && STATE.precios[prod].suelta) || 0;
  if (libreQtyModo === 'variante') return precioFor(prod, libreQtyVarianteKey);
  return (STATE.precios[prod] && STATE.precios[prod].unidad) || 0;
}

function cambiarCantidadLibre(delta) {
  const nueva = libreQtyActual + delta;
  if (nueva < 1) return;
  const stockVal = stockDisponiblePedido(libreQtyProd);
  const qtyEquivalente = nueva * qtyDocenasPorUnidad(libreQtyProd);
  if (qtyEquivalente > stockVal) {
    showToast('No hay suficiente stock de ' + STATE.productos[libreQtyProd].label + ' (' + fmtCantidad(libreQtyProd, stockVal) + ' disponibles)');
    return;
  }
  libreQtyActual = nueva;
  actualizarDisplayLibre();
}

function actualizarDisplayLibre() {
  document.getElementById('libre-qty-display').textContent = libreQtyActual;
  const precioUnidad = precioPorUnidadActual(libreQtyProd);
  document.getElementById('libre-qty-precio').textContent = fmtMoney(precioUnidad * libreQtyActual);
}

function confirmarCantidadLibre() {
  const p = STATE.productos[libreQtyProd];
  const precioUnidad = precioPorUnidadActual(libreQtyProd);
  cerrarModal('overlay-qty');
  if (libreQtyModo === 'suelta') {
    iniciarVenta(libreQtyProd, 'custom', {
      qty: libreQtyActual / unidadesPorDocena(libreQtyProd),
      label: libreQtyActual + ' suelta' + (libreQtyActual === 1 ? '' : 's'),
      monto: precioUnidad * libreQtyActual
    });
  } else if (libreQtyModo === 'variante') {
    const variante = (p.variantes || []).find(v => v.key === libreQtyVarianteKey);
    iniciarVenta(libreQtyProd, 'custom', {
      qty: variante.qty * libreQtyActual,
      label: libreQtyActual > 1 ? (libreQtyActual + ' x ' + variante.label) : variante.label,
      monto: precioUnidad * libreQtyActual
    });
  } else {
    iniciarVenta(libreQtyProd, 'custom', {
      qty: libreQtyActual,
      label: libreQtyActual + ' ' + p.unit,
      monto: precioUnidad * libreQtyActual
    });
  }
}


/* ================= TEMA (claro/oscuro) ================= */
function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  try {
    localStorage.setItem('doldi_theme', t);
  } catch (e) {}
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

/* ================= INICIO (resumen del mes + lista por día) ================= */
let mesOffsetInicio = 0;

function moverMesInicio(delta) {
  const nuevo = mesOffsetInicio + delta;
  if (nuevo > 0) return;
  mesOffsetInicio = nuevo;
  renderInicio();
}

function renderInicio() {
  const wrap = document.getElementById('inicio-lista');
  if (!wrap) return;
  const ref = new Date();
  ref.setDate(1);
  ref.setMonth(ref.getMonth() + mesOffsetInicio);
  const r = claveYEtiquetaPeriodo(ref.getTime(), 'mes');
  const nombreMes = ref.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
  document.getElementById('inicio-mes-label').textContent = nombreMes.charAt(0).toUpperCase() + nombreMes.slice(1);
  document.getElementById('inicio-mes-sig').style.opacity = mesOffsetInicio === 0 ? '0.3' : '1';

  if (cargandoDatos()) {
    ['inicio-vendiste', 'inicio-gastos', 'inicio-caja'].forEach(id => { document.getElementById(id).textContent = '…'; });
    document.getElementById('inicio-avisos').innerHTML = '';
    wrap.innerHTML = '<div class="empty">Cargando…</div>';
    return;
  }
  const ventas = STATE.ventas.filter(v => v.ts >= r.inicio && v.ts < r.fin);
  const gastos = STATE.remis.filter(m => m.ts >= r.inicio && m.ts < r.fin);
  const totalVend = ventas.reduce((s, v) => s + v.monto, 0);
  const totalGast = gastos.reduce((s, m) => s + (m.tipo === 'ingreso' ? -m.monto : m.monto), 0);
  document.getElementById('inicio-vendiste').textContent = fmtMoney(totalVend);
  document.getElementById('inicio-gastos').textContent = fmtMoney(totalGast);
  document.getElementById('inicio-caja').textContent = fmtMoney(STATE.caja.total || 0);

  // Avisos rápidos (solo los que tienen algo)
  const meDeben = STATE.ventas.filter(v => v.pagado === false).reduce((s, v) => s + v.monto, 0) + (STATE.cobrar || []).reduce((s, d) => s + d.monto, 0);
  const debo = (STATE.debo || []).reduce((s, d) => s + d.monto, 0);
  const enEspera = STATE.pedidos.filter(p => p.estado === 'pendiente').length;
  let avisos = '';
  if (enEspera > 0) avisos += `<button class="aviso" onclick="irATab('pedidos')">📋 ${enEspera} ${enEspera === 1 ? 'pedido' : 'pedidos'} en espera</button>`;
  if (meDeben > 0) avisos += `<button class="aviso" onclick="irATab('debe')">⏳ Te deben ${fmtMoney(meDeben)}</button>`;
  if (debo > 0) avisos += `<button class="aviso" onclick="irATab('debo')">🔒 Debés ${fmtMoney(debo)}</button>`;
  document.getElementById('inicio-avisos').innerHTML = avisos;

  // Movimientos: ventas agrupadas por pedido + gastos, todo junto y por día
  const movs = [];
  agruparVentasPorPedido(ventas).forEach(sg => {
    const ped = sg.pedidoId ? STATE.pedidos.find(p => p.id === sg.pedidoId) : null;
    const nombre = (ped && ped.cliente && ped.cliente.toLowerCase() !== 'sin nombre') ? ped.cliente : (sg.items[0].clienteNombre || 'Venta');
    const detalle = sg.items.map(i => {
      const pn = (STATE.productos[i.prod] && STATE.productos[i.prod].label) || i.prod;
      return i.qtyLabel ? (i.qtyLabel + ' de ' + pn) : pn;
    }).join(', ');
    movs.push({ tipo: 'venta', ts: sg.ts, titulo: nombre, detalle, monto: sg.monto, debe: sg.items[0].pagado === false });
  });
  gastos.forEach(m => {
    const cat = (m.categoria === 'insumos' || m.categoria === 'delivery') ? 'Producción' : m.categoria === 'personal' ? 'Personal' : 'Gasto';
    movs.push({ tipo: m.tipo === 'ingreso' ? 'ingreso' : ('gasto-' + (m.categoria === 'delivery' ? 'insumos' : (m.categoria || 'viejo'))), ts: m.ts, titulo: m.concepto || cat, detalle: cat, monto: m.monto, emoji: m.emoji || iconoAutoGasto(m.concepto) });
  });
  if (movs.length === 0) {
    wrap.innerHTML = '<div class="empty">Todavía no hay movimientos este mes.<br>Tocá el botón <b>+</b> para anotar el primero.</div>';
    return;
  }
  movs.sort((a, b) => b.ts - a.ts);

  const estilos = {
    'venta': { bg: 'var(--green-soft)', fg: 'var(--green)', ic: TABS_INFO.pedidos.icono },
    'gasto-insumos': { bg: 'var(--red-soft)', fg: 'var(--red)', ic: TABS_INFO.productos.icono },
    'gasto-personal': { bg: 'var(--orange-soft)', fg: 'var(--orange-dark)', ic: TABS_INFO.remis.icono },
    'gasto-delivery': { bg: 'rgba(59,130,196,0.16)', fg: '#3b82c4', ic: '<path d="M5 11.5l1.3-4A2 2 0 0 1 8.2 6.2h7.6a2 2 0 0 1 1.9 1.3l1.3 4"/><rect x="2.7" y="11.5" width="18.6" height="5.2" rx="1.6"/><circle cx="7.3" cy="18.7" r="1.6"/><circle cx="16.7" cy="18.7" r="1.6"/>' },
    'gasto-viejo': { bg: 'var(--border)', fg: 'var(--text-2)', ic: TABS_INFO.remis.icono },
    'ingreso': { bg: 'var(--green-soft)', fg: 'var(--green)', ic: TABS_INFO.caja.icono }
  };
  const diaClave = ts => { const d = new Date(ts); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); };
  const dias = [];
  const porDia = {};
  movs.forEach(m => {
    const k = diaClave(m.ts);
    if (!porDia[k]) { porDia[k] = { ts: m.ts, movs: [], vend: 0, gast: 0 }; dias.push(porDia[k]); }
    porDia[k].movs.push(m);
    if (m.tipo === 'venta') porDia[k].vend += m.monto;
    else if (m.tipo === 'ingreso') porDia[k].gast -= m.monto;
    else porDia[k].gast += m.monto;
  });
  wrap.innerHTML = dias.map(d => {
    const fecha = new Date(d.ts);
    const dia = fecha.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }).replace('.', '');
    const sem = fecha.toLocaleDateString('es-AR', { weekday: 'long' });
    const totales = [d.vend ? `<span style="color:var(--green);">+${fmtMoney(d.vend)}</span>` : '', d.gast ? `<span style="color:var(--red);">−${fmtMoney(d.gast)}</span>` : ''].filter(Boolean).join(' &nbsp; ');
    const filas = d.movs.map(m => {
      const e = estilos[m.tipo] || estilos['gasto-viejo'];
      const esVenta = m.tipo === 'venta' || m.tipo === 'ingreso';
      const hora = new Date(m.ts).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
      return `<div class="mov-row">
        <div class="mov-ico" style="background:${e.bg}; color:${e.fg};">${m.emoji ? `<span style="font-size:20px; line-height:1;">${m.emoji}</span>` : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${e.ic}</svg>`}</div>
        <div class="mov-info"><div class="mov-t">${m.titulo}${m.debe ? ' <span class="mov-debe">Debe</span>' : ''}</div><div class="mov-d">${hora} · ${m.detalle}</div></div>
        <div class="mov-m" style="color:${esVenta ? 'var(--green)' : 'var(--red)'};">${esVenta ? '+' : '−'}${fmtMoney(m.monto)}</div>
      </div>`;
    }).join('');
    return `<div class="dia-bloque"><div class="dia-head"><span><b>${dia}</b> · ${sem.charAt(0).toUpperCase() + sem.slice(1)}</span><span class="dia-tot">${totales}</span></div>${filas}</div>`;
  }).join('');
}

/* ================= MÁS (menú simple) ================= */
function renderMas() {
  const wrap = document.getElementById('mas-lista');
  if (!wrap) return;
  const meDeben = STATE.ventas.filter(v => v.pagado === false).reduce((s, v) => s + v.monto, 0) + (STATE.cobrar || []).reduce((s, d) => s + d.monto, 0);
  const debo = (STATE.debo || []).reduce((s, d) => s + d.monto, 0);
  const filas = [
    ['caja', 'Caja', fmtMoney(STATE.caja.total || 0)],
    ['debe', 'Me deben', meDeben ? fmtMoney(meDeben) : ''],
    ['debo', 'Yo debo', debo ? fmtMoney(debo) : ''],
    ['clientes', 'Clientes y puntos', ''],
    ['stock', 'Stock', ''],
    ['productos', 'Productos', ''],
    ['precios', 'Precios', ''],
    ['config', 'Configuración', '']
  ];
  wrap.innerHTML = filas.map(([id, label, valor]) => `<button class="mas-row" onclick="irATab('${id}')">
    <span class="mas-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${(TABS_INFO[id] || {}).icono || ''}</svg></span>
    <span class="mas-label">${label}</span>
    <span class="mas-valor">${valor}</span>
    <svg class="mas-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6l6 6-6 6"/></svg>
  </button>`).join('');
}

/* ================= BOTÓN + (carga rápida) ================= */
function agregarRapido(tipo) {
  cerrarModal('overlay-agregar');
  if (tipo === 'pedido') abrirPedidoForm();
  else if (tipo === 'debo') abrirDeboForm();
  else abrirRemisMov(tipo);
}

// Cada vez que cambian ventas, gastos, caja, pedidos o deudas, se refresca
// también Inicio y el menú Más (agrupado para no repetir trabajo).
// Agrupa cambios de Firestore y solo dibuja la pantalla visible.
const _vistasPendientes = new Set();
let _frameVistas = null;
function programarVistas(...vistas) {
  vistas.forEach(v => _vistasPendientes.add(v));
  if (_frameVistas !== null) return;
  _frameVistas = requestAnimationFrame(() => {
    _frameVistas = null;
    const pendientes = new Set(_vistasPendientes);
    _vistasPendientes.clear();
    const activa = document.querySelector('.tab-panel.active')?.id?.slice(4);
    if (pendientes.has('debe') && activa !== 'debe') actualizarBadgeDeudas();
    if (pendientes.has(activa)) {
      const renders = {inicio:renderInicio, mas:renderMas, stock:renderStock,
        precios:renderPrecios, productos:renderProductosLista, pedidos:renderPedidos,
        caja:renderCaja, ventas:()=>{renderVentas();renderResumen();}, remis:renderRemis,
        debe:renderDebe, debo:renderDebo, clientes:()=>{renderPremios();renderConfigPuntos();renderListaClientes();}};
      try { renders[activa]?.(); } catch(e) { console.error('Render', activa, e); }
    }
    if (pendientes.has('checkout') && document.getElementById('overlay-confirm')?.classList.contains('show')) {
      const nombre = document.getElementById('venta-cliente-nombre')?.value;
      renderClienteVenta();
      const input = document.getElementById('venta-cliente-nombre');
      if (input && nombre !== undefined) input.value = nombre;
    }
  });
}
function programarRenderInicio() { programarVistas('inicio','mas'); }
['renderVentas','renderRemis','renderCaja','renderDebe','renderDebo','renderPedidos'].forEach(nombre => {
  const original = window[nombre];
  if (typeof original !== 'function') return;
  window[nombre] = function () {
    const res = original.apply(this, arguments);
    if (document.querySelector('#tab-inicio.active, #tab-mas.active')) programarRenderInicio();
    return res;
  };
});
/* ================= INIT ================= */
function iniciarApp() {
  let savedTheme = 'light';
  try {
    savedTheme = localStorage.getItem('doldi_theme') || 'light';
  } catch (e) {}
  applyTheme(savedTheme);
  aplicarModoRepartidor();
  if (esModoRepartidor()) irATab('pedidos');
  renderInicio();
  renderBottomNav();
  const cfg = getSavedFirebaseConfig();
  if (cfg) {
    document.getElementById('config-input').value = JSON.stringify(cfg, null, 2).replace(/^\{|\}$/g, '').trim();
    initFirebase(cfg);
  } else {
    updateConnStatus(false);
  }
}
iniciarApp();

/* ================= ACTUALIZACIÓN AUTOMÁTICA ================= */
// El celular guarda copias de la página y a veces se queda con una versión vieja
// aunque ya haya una nueva. Esto le pregunta al servidor cuál es la versión de
// index.html (sin usar la copia guardada) y, si cambió, recarga la app sola.
// - No recarga si hay un formulario abierto (para no perder lo que se está cargando).
// - Intenta una sola vez por versión, así nunca entra en un bucle.
async function buscarActualizacion() {
  if (!_APP_V || !navigator.onLine) return;
  if (document.querySelector('.overlay.show')) return;
  try {
    const r = await fetch(location.pathname + '?x=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const m = (await r.text()).match(/script\.js\?v=([A-Za-z0-9]+)/);
    if (!m || m[1] === _APP_V) return;
    const yaIntentada = sessionStorage.getItem('doldi_actualizado_a');
    if (yaIntentada === m[1]) return;
    sessionStorage.setItem('doldi_actualizado_a', m[1]);
    location.replace(location.pathname + '?v=' + m[1]);
  } catch (e) {}
}
setTimeout(buscarActualizacion, 3000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') buscarActualizacion();
});
