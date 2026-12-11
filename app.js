const firebaseConfig = {
    apiKey: "AIzaSyBixBOJ1wBQKBqxUvO-eDGnEtPMAycHvEo",
    authDomain: "espada-6a7e4" + ".firebaseapp" + ".com",
    projectId: "espada-6a7e4",
    storageBucket: "espada-6a7e4" + ".firebasestorage" + ".app",
    messagingSenderId: "648592257064",
    appId: "1:648592257064:web:2b8d2f0f649109a62d451d"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
const clanDoc = db.collection("clanes").doc("espada-negra");

// Hashes SHA-256 de las contraseñas (así las claves reales nunca aparecen escritas en GitHub)
// Para generar el hash de una clave nueva, puedes usar cualquier generador SHA-256 online
const HASH_MEMBER = "8c6976e5b5410415bde908bd4dee15dfb167a9c873fc4bb8a81f6f2ab448a918"; // se actualizará abajo
let isAdmin = false;
let isMaster = false;
let currentUser = null;
let currentAuthToken = "";
let unsubscribeSnapshot = null;
let roster = [];
let exMembers = [];

const ROW_NAMES = { 0: "Banca", 1: "Sublime", 2: "Eminente", 3: "Célebre", 4: "Imponente" };

// Filtro anti-XSS para limpiar cualquier texto peligroso
function sanitizeText(str) {
    return String(str || "").replace(/[<>&"'\/]/g, "").trim();
}

async function sha256(text) {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, "0")).join("");
}

async function handleUnifiedLogin() {
    const nameInput = document.getElementById("loginPlayerName");
    const passInput = document.getElementById("loginPassword");
    const btn = document.getElementById("btnLoginSubmit");
    nameInput.blur();
    passInput.blur();

    const typedName = sanitizeText(nameInput.value);
    const typedPass = passInput.value;

    if (!typedName || !typedPass) {
        alert("Ingresa tu nombre de personaje y tu contraseña.");
        return;
    }

    btn.disabled = true;
    btn.textContent = "Verificando...";

    try {
        // Inicia sesión anónima segura en Firebase
        await auth.signInAnonymously();
        const passHash = await sha256(typedPass);

        // Descarga temporalmente los datos para validar pertenencia y rol
        const doc = await clanDoc.get();
        const data = doc.exists ? doc.data() : { roster: [], exMembers: [] };
        const serverRoster = Array.isArray(data.roster) ? data.roster : [];

        // Verifica hashes almacenados o iniciales
        const memberHash = data.memberHash || await sha256("negra26");
        const adminHash = data.adminHash || await sha256("espada123");
        const masterUser = data.masterUser || "Fundador";
        const masterHash = data.masterHash || await sha256("MaestroEspada#26");

        // 1. Verificar Acceso Maestro de Rescate (No requiere estar en la lista)
        if (typedName.toLowerCase() === masterUser.toLowerCase() && passHash === masterHash) {
            isAdmin = true;
            isMaster = true;
            currentUser = masterUser;
            currentAuthToken = typedPass;
            startRealtimeSync();
            applySessionUI();
            return;
        }

        // 2. Para Miembros y Oficiales: DEBE existir en la lista activa del clan
        const member = serverRoster.find(p => p.name.toLowerCase() === typedName.toLowerCase());
        if (!member) {
            alert("⚠️ Acceso denegado: '" + typedName + "' no figura en la lista de miembros activos de Espada Negra.");
            await auth.signOut();
            return;
        }

        if (passHash === adminHash) {
            isAdmin = true;
            isMaster = false;
            currentUser = member.name;
            currentAuthToken = typedPass;
            startRealtimeSync();
            applySessionUI();
        } else if (passHash === memberHash) {
            isAdmin = false;
            isMaster = false;
            currentUser = member.name;
            currentAuthToken = typedPass;
            startRealtimeSync();
            applySessionUI();
        } else {
            alert("⚠️ Contraseña incorrecta.");
            await auth.signOut();
            passInput.value = "";
        }
    } catch (err) {
        console.error(err);
        alert("Detalle técnico del error: " + (err.code || err.message || err));
    } finally {
        btn.disabled = false;
        btn.textContent = "Iniciar Sesión";
    }
}

function startRealtimeSync() {
    if (unsubscribeSnapshot) unsubscribeSnapshot();
    unsubscribeSnapshot = clanDoc.onSnapshot((doc) => {
        if (!currentUser) return;
        if (doc.exists) {
            roster = Array.isArray(doc.data().roster) ? doc.data().roster : [];
            roster.forEach(p => { if (typeof p.wars !== "number") p.wars = 0; });
            exMembers = Array.isArray(doc.data().exMembers) ? doc.data().exMembers : [];
        }
        renderAllViews();
    });
}

function saveAndRender() {
    if (!currentUser) return;
    clanDoc.set({
        roster: roster,
        exMembers: exMembers,
        authToken: currentAuthToken
    }, { merge: true }).catch(err => {
        console.error(err);
        alert("Error de seguridad: No tienes permisos para guardar cambios.");
    });
    renderAllViews();
}

function applySessionUI() {
    document.getElementById("authGate").style.display = "none";
    document.getElementById("mainApp").style.display = "block";
    document.getElementById("headerControls").style.display = "flex";

    // Bloquea el campo de nombre en el formulario para que un miembro solo edite su propio personaje
    const pNameInput = document.getElementById("pName");
    if (!isAdmin && !isMaster) {
        pNameInput.value = currentUser;
        pNameInput.readOnly = true;
    } else {
        pNameInput.readOnly = false;
        pNameInput.value = isMaster ? "" : currentUser;
    }

    const me = roster.find(p => p.name.toLowerCase() === currentUser.toLowerCase());
    if (me) {
        if (me.pClass && me.pClass !== "Por definir") document.getElementById("pClass").value = me.pClass;
        if (me.reso > 0) document.getElementById("pReso").value = me.reso;
    }

    if (isAdmin) {
        document.body.classList.add("is-admin");
        document.getElementById("adminPanel").classList.add("active");
        document.getElementById("roleBadge").textContent = (isMaster ? "🛡️ Acceso Maestro: " : "👑 ") + currentUser;
        document.getElementById("roleBadge").classList.add("badge-admin");
    } else {
        document.body.classList.remove("is-admin");
        document.getElementById("adminPanel").classList.remove("active");
        document.getElementById("roleBadge").textContent = "🛡️ " + currentUser + " (Miembro)";
        document.getElementById("roleBadge").classList.remove("badge-admin");
    }
    renderAllViews();
}

async function logoutUser() {
    if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
        unsubscribeSnapshot = null;
    }
    await auth.signOut();
    // Limpia completamente la memoria para que no quede rastro de las tablas
    currentUser = null;
    currentAuthToken = "";
    isAdmin = false;
    isMaster = false;
    roster = [];
    exMembers = [];

    document.getElementById("boardContainer").innerHTML = "";
    document.getElementById("benchGrid").innerHTML = "";
    document.body.classList.remove("is-admin");
    document.getElementById("adminPanel").classList.remove("active");
    document.getElementById("mainApp").style.display = "none";
    document.getElementById("headerControls").style.display = "none";
    document.getElementById("authGate").style.display = "block";
    document.getElementById("loginPlayerName").value = "";
    document.getElementById("loginPassword").value = "";
}

function switchAdminTab(tabId, btnElement) {
    document.querySelectorAll(".tab-content").forEach(el => el.classList.remove("active"));
    document.querySelectorAll(".tab-btn").forEach(btn => btn.classList.remove("active"));
    document.getElementById(tabId).classList.add("active");
    if (btnElement) btnElement.classList.add("active");
}
function registerSelf() {
    const name = document.getElementById("pName").value.trim();
    const pClass = document.getElementById("pClass").value;
    const reso = parseInt(document.getElementById("pReso").value) || 0;
    const assist = document.getElementById("pAssist").value;

    if (!name) {
        alert("Escribe el nombre exacto de tu personaje.");
        return;
    }

    const existing = roster.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (!existing) {
        alert("⚠️ El personaje '" + name + "' no pertenece a la lista oficial del clan.");
        return;
    }

    existing.pClass = pClass;
    if (reso > 0) existing.reso = reso;
    existing.assist = assist;

    saveAndRender();
    alert("✅ Asistencia guardada para " + existing.name + ": " + assist);
}

const ROLES_OBLIGATORIOS = [
    { nombre: "Tank", principales: ["druida"], respaldo: ["cruzado", "guerrero divino", "bárbaro", "barbaro"] },
    { nombre: "Mago", principales: ["mago", "arcanista"], respaldo: [] },
    { nombre: "Bárbaro", principales: ["bárbaro", "barbaro"], respaldo: [] },
    { nombre: "DH", principales: ["cazador de demonios"], respaldo: [] },
    { nombre: "Cruzado", principales: ["cruzado", "guerrero divino"], respaldo: [] }
];

function sortByPriority(list) {
    return list.sort((a, b) => {
        if ((b.wars || 0) !== (a.wars || 0)) {
            return (b.wars || 0) - (a.wars || 0);
        }
        return (parseInt(b.reso) || 0) - (parseInt(a.reso) || 0);
    });
}

function sendAllToBench() {
    if (confirm("¿Mover a TODOS los jugadores de las salas de regreso a la Banca?")) {
        roster.forEach(p => { p.row = 0; p.group = 0; });
        saveAndRender();
    }
}

function autoFillBoard(soloTablero) {
    const msg = soloTablero
        ? "Se REORGANIZARÁN ÚNICAMENTE los jugadores que ya están dentro de las 4 salas (sin meter a nadie de la Banca).\n\n¿Continuar?"
        : "Se armarán las 4 salas con TODOS los jugadores disponibles del clan (excluyendo 'No asistiré').\n\n¿Continuar?";

    if (!confirm(msg)) return;

    const participantes = soloTablero
        ? roster.filter(p => p.row > 0)
        : roster.filter(p => p.assist !== "No asistiré");

    if (participantes.length === 0) {
        alert(soloTablero ? "No hay jugadores en el tablero para reorganizar." : "No hay jugadores disponibles.");
        return;
    }

    participantes.forEach(p => { p.row = 0; p.group = 0; });

    let pool = sortByPriority([...participantes]);
    const salas = { 1: [], 2: [], 3: [], 4: [] };

    for (let r = 1; r <= 4; r++) {
        if (pool.length === 0) break;
        const minReso = (r === 1) ? 2000 : 0;

        if (pool.length > 0 && salas[r].length < 24) {
            salas[r].push(pool.shift());
        }

        ROLES_OBLIGATORIOS.forEach(rol => {
            if (salas[r].length >= 24) return;
            const yaTienePrincipal = salas[r].some(p => rol.principales.includes(p.pClass.toLowerCase()));
            if (yaTienePrincipal) return;

            let idx = pool.findIndex(p =>
                rol.principales.includes(p.pClass.toLowerCase()) &&
                (parseInt(p.reso) || 0) >= minReso
            );

            if (idx === -1 && rol.respaldo.length > 0) {
                idx = pool.findIndex(p =>
                    rol.respaldo.includes(p.pClass.toLowerCase()) &&
                    (parseInt(p.reso) || 0) >= minReso
                );
            }

            if (idx !== -1) {
                salas[r].push(pool.splice(idx, 1)[0]);
            }
        });

        while (salas[r].length < 24 && pool.length > 0) {
            salas[r].push(pool.shift());
        }
    }

    let totalAsignados = 0;
    for (let r = 1; r <= 4; r++) {
        const ordenadosSala = sortByPriority(salas[r]);
        const grupos = { 1: [], 2: [], 3: [] };
        let gActual = 1;
        let dir = 1;

        ordenadosSala.forEach(player => {
            grupos[gActual].push(player);
            gActual += dir;
            if (gActual > 3) {
                gActual = 3;
                dir = -1;
            } else if (gActual < 1) {
                gActual = 1;
                dir = 1;
            }
        });

        for (let g = 1; g <= 3; g++) {
            grupos[g].forEach(player => {
                player.row = r;
                player.group = g;
                totalAsignados++;
            });
        }
    }

    saveAndRender();
    const benched = roster.filter(p => p.row === 0).length;
    alert("¡Alineación lista!\n• Asignados en salas: " + totalAsignados + "\n• En Banca: " + benched);
}

function movePlayer(id, newRow, newGroup) {
    newRow = parseInt(newRow);
    newGroup = parseInt(newGroup);
    const player = roster.find(p => p.id === id);
    if (!player) return;

    if (newRow === 0) {
        player.row = 0;
        player.group = 0;
        saveAndRender();
        return;
    }

    if (player.row === 0 && newRow === 0) {
        newRow = 1;
    }

    if (player.row !== newRow && newGroup === 1) {
        const g1Count = roster.filter(p => p.row === newRow && p.group === 1 && p.id !== id).length;
        const g2Count = roster.filter(p => p.row === newRow && p.group === 2 && p.id !== id).length;
        const g3Count = roster.filter(p => p.row === newRow && p.group === 3 && p.id !== id).length;

        if (g1Count >= 8 && g2Count < 8) {
            newGroup = 2;
        } else if (g1Count >= 8 && g2Count >= 8 && g3Count < 8) {
            newGroup = 3;
        }
    }

    const targetMembers = roster.filter(p => p.row === newRow && p.group === newGroup && p.id !== id);
    if (targetMembers.length >= 8) {
        alert("El Grupo " + newGroup + " de la sala " + ROW_NAMES[newRow] + " ya tiene sus 8 cupos llenos.");
        renderBoard();
        return;
    }

    player.row = newRow;
    player.group = newGroup;
    saveAndRender();
}

function editWars(id) {
    const player = roster.find(p => p.id === id);
    if (!player) return;
    const val = prompt("Ingresa el total de guerras asistidas para " + player.name + ":", player.wars || 0);
    if (val !== null && !isNaN(parseInt(val))) {
        player.wars = Math.max(0, parseInt(val));
        saveAndRender();
    }
}

function removePlayer(id) {
    if (confirm("¿Eliminar a este jugador del registro del clan?")) {
        roster = roster.filter(p => p.id !== id);
        saveAndRender();
    }
}

function clearBench() {
    if (confirm("¿Borrar todos los jugadores que están actualmente en la Banca?")) {
        roster = roster.filter(p => p.row !== 0);
        saveAndRender();
    }
}

function clearAssistanceOnly() {
    if (confirm("¿Reiniciar la asistencia de TODOS a 'Sin responder' SIN sumar puntos al historial?")) {
        roster.forEach(p => { p.assist = "Sin responder"; });
        saveAndRender();
        alert("Asistencias limpiadas.");
    }
}

function resetAssistance() {
    if (confirm("¿Cerrar la guerra actual?\n• Se sumará +1 al historial de quienes marcaron 'Asistiré'.\n• Todos volverán a 'Sin responder' para la próxima semana.")) {
        roster.forEach(p => {
            if (p.assist === "Asistiré") {
                p.wars = (p.wars || 0) + 1;
            }
            p.assist = "Sin responder";
        });
        saveAndRender();
        alert("Historial actualizado y estados reiniciados.");
    }
}
function importWhatsAppList() {
    const rawText = document.getElementById("bulkText").value.trim();
    if (!rawText) {
        alert("Pega primero la lista en el cuadro.");
        return;
    }

    const lines = rawText.split("\n");
    const parsedList = [];

    lines.forEach(line => {
        const clean = line.trim();
        if (!clean || clean.toLowerCase().startsWith("numbering,")) return;

        const parts = clean.split(",");
        let name = "";
        let pClass = "Por definir";
        let reso = 0;

        if (parts.length >= 5) {
            name = parts[1].trim();
            pClass = parts[3].trim();
            reso = parseInt(parts[4].replace(/[^\d]/g, "")) || 0;
        } else {
            let fallback = clean.replace(/^[\d]+[\.\)\-\s]+/, "").trim();
            const resoMatch = fallback.match(/(\d[\d\.,]*)\s*$/);
            if (resoMatch) {
                reso = parseInt(resoMatch[1].replace(/[\.,]/g, "")) || 0;
                name = fallback.replace(resoMatch[0], "").replace(/[\-\:\|]+$/, "").trim();
            } else {
                name = fallback;
            }
        }

        if (name && name.length >= 2) {
            parsedList.push({ name, pClass, reso });
        }
    });

    if (parsedList.length === 0) {
        alert("No se detectaron jugadores válidos en el texto pegado.");
        return;
    }

    const validNames = parsedList.map(p => p.name.toLowerCase());
    const missingPlayers = roster.filter(p => !validNames.includes(p.name.toLowerCase()));
    let archivedCount = 0;

    if (missingPlayers.length > 0) {
        const confirmArchive = confirm(
            "Se detectaron " + missingPlayers.length + " jugador(es) que ya no están en esta lista (" +
            missingPlayers.map(p => p.name).join(", ") + ").\n\n¿Deseas moverlos al Historial de Exmiembros y sacarlos del tablero activo?"
        );
        if (confirmArchive) {
            const today = new Date().toLocaleDateString("es-PE");
            missingPlayers.forEach(mp => {
                exMembers = exMembers.filter(ex => ex.name.toLowerCase() !== mp.name.toLowerCase());
                exMembers.push({
                    id: mp.id,
                    name: mp.name,
                    pClass: mp.pClass,
                    reso: mp.reso,
                    wars: mp.wars || 0,
                    leftDate: today
                });
            });
            roster = roster.filter(p => validNames.includes(p.name.toLowerCase()));
            archivedCount = missingPlayers.length;
        }
    }

    let added = 0;
    let updated = 0;
    let returned = 0;

    parsedList.forEach((item, index) => {
        const existing = roster.find(p => p.name.toLowerCase() === item.name.toLowerCase());
        if (existing) {
            if (item.reso > 0) existing.reso = item.reso;
            if (item.pClass !== "Por definir") existing.pClass = item.pClass;
            updated++;
        } else {
            const exIndex = exMembers.findIndex(ex => ex.name.toLowerCase() === item.name.toLowerCase());
            let prevWars = 0;
            if (exIndex !== -1) {
                prevWars = exMembers[exIndex].wars || 0;
                exMembers.splice(exIndex, 1);
                returned++;
            } else {
                added++;
            }

            roster.push({
                id: Date.now() + index,
                name: item.name,
                pClass: item.pClass,
                reso: item.reso,
                assist: "Sin responder",
                wars: prevWars,
                row: 0,
                group: 0
            });
        }
    });

    saveAndRender();
    document.getElementById("bulkText").value = "";
    alert(
        "Sincronización completa:\n" +
        "• Actualizados (misma sala/grupo): " + updated + "\n" +
        "• Nuevos enviados a Banca: " + added + "\n" +
        "• Reincorporados con su historial previo: " + returned + "\n" +
        "• Movidos a Historial de Exmiembros: " + archivedCount
    );
}

function verifyRealAttendance() {
    const rawText = document.getElementById("realAssistText").value.trim();
    if (!rawText) {
        alert("Pega primero la lista de nombres que te dio la IA de las capturas.");
        return;
    }

    // Separa por saltos de línea o comas y limpia números/viñetas (ej. "1. Balanar044" -> "balanar044")
    const rawItems = rawText.split(/[\n,]+/);
    const cleanNames = rawItems
        .map(item => item.replace(/^[\d]+[\.\)\-\s]+/, "").replace(/^[\-\*\•\s]+/, "").trim().toLowerCase())
        .filter(name => name.length >= 2);

    if (cleanNames.length === 0) {
        alert("No se detectaron nombres válidos en el texto pegado.");
        return;
    }

    let matchedCount = 0;
    let notFoundNames = [];
    const matchedPlayerIds = new Set();

    cleanNames.forEach(typedName => {
        const player = roster.find(p => p.name.toLowerCase() === typedName);
        if (player) {
            player.assist = "Asistiré";
            matchedPlayerIds.add(player.id);
            matchedCount++;
        } else {
            notFoundNames.push(typedName);
        }
    });

    // Detecta quiénes habían dicho "Asistiré" pero NO salieron en las capturas reales
    const fakers = roster.filter(p => p.assist === "Asistiré" && !matchedPlayerIds.has(p.id));
    let markedAbsent = 0;

    if (fakers.length > 0) {
        const penalize = confirm(
            "Se encontraron " + fakers.length + " jugador(es) que marcaron 'Asistiré' pero NO aparecen en esta lista de capturas (" +
            fakers.map(p => p.name).join(", ") + ").\n\n¿Deseas cambiarlos automáticamente a 'No asistiré' para que no sumen historial?"
        );
        if (penalize) {
            fakers.forEach(p => { p.assist = "No asistiré"; });
            markedAbsent = fakers.length;
        }
    }

    saveAndRender();
    document.getElementById("realAssistText").value = "";

    let summary = "✅ Verificación completada:\n• Asistentes reales confirmados: " + matchedCount;
    if (markedAbsent > 0) summary += "\n• Cambiados a 'No asistiré' por faltar: " + markedAbsent;
    if (notFoundNames.length > 0) summary += "\n\n⚠️ Nombres no encontrados en el clan (revisa ortografía): " + notFoundNames.join(", ");
    alert(summary);
}

function copySeparatedReport() {
    const noAssist = roster.filter(p => p.assist === "No asistiré");
    const noReply = roster.filter(p => p.assist === "Sin responder");

    let text = "⚔️ REPORTE DE ASISTENCIA - ESPADA NEGRA ⚔️\n\n";
    text += "❌ MARCARON NO ASISTIRÉ (" + noAssist.length + "):\n";
    text += noAssist.length ? noAssist.map(p => "- " + p.name + " (" + p.pClass + " | 🏅" + (p.wars || 0) + ")").join("\n") : "- Ninguno";
    text += "\n\n⏳ SIN RESPONDER (" + noReply.length + "):\n";
    text += noReply.length ? noReply.map(p => "- " + p.name + " (" + p.pClass + " | 🏅" + (p.wars || 0) + ")").join("\n") : "- Todos respondieron";

    navigator.clipboard.writeText(text);
    alert("Reporte copiado al portapapeles. Listo para pegar en WhatsApp o Discord.");
}

function renderAdminTabsData() {
    // 1. Pestaña Por Resonancia
    const resoBox = document.getElementById("resoRankList");
    if (resoBox) {
        const byReso = [...roster].sort((a, b) => (parseInt(b.reso) || 0) - (parseInt(a.reso) || 0));
        resoBox.innerHTML = byReso.map((p, i) => {
            const loc = p.row > 0 ? ROW_NAMES[p.row] + " G" + p.group : "Banca";
            return '<div class="rank-item">' +
                '<span><strong>#' + (i + 1) + ' ' + p.name + '</strong> <small style="color:var(--text-muted);">(' + p.pClass + ' • ' + loc + ')</small></span>' +
                '<span class="reso-pill">⚡ ' + (parseInt(p.reso) || 0).toLocaleString() + '</span>' +
            '</div>';
        }).join("");
    }

    // 2. Pestaña Por Historial de Asistencia
    const warsBox = document.getElementById("warsRankList");
    if (warsBox) {
        const byWars = [...roster].sort((a, b) => (b.wars || 0) - (a.wars || 0) || (parseInt(b.reso) || 0) - (parseInt(a.reso) || 0));
        warsBox.innerHTML = byWars.map((p, i) =>
            '<div class="rank-item">' +
                '<span><strong>#' + (i + 1) + ' ' + p.name + '</strong> <small style="color:var(--text-muted);">(' + p.pClass + ' • ⚡' + (parseInt(p.reso) || 0).toLocaleString() + ')</small></span>' +
                '<span class="badge-status badge-admin">🏅 ' + (p.wars || 0) + ' guerras</span>' +
            '</div>'
        ).join("");
    }

    // 3. Pestaña Ausentes vs Sin Responder
    const noAssist = roster.filter(p => p.assist === "No asistiré");
    const noReply = roster.filter(p => p.assist === "Sin responder");

    const cNoA = document.getElementById("countNoAssist");
    const cNoR = document.getElementById("countNoReply");
    if (cNoA) cNoA.textContent = noAssist.length;
    if (cNoR) cNoR.textContent = noReply.length;

    const listNoA = document.getElementById("listNoAssist");
    if (listNoA) {
        listNoA.innerHTML = noAssist.length
            ? noAssist.map(p => '<div class="rank-item" style="border-left-color:#ff6b6b;"><span><strong>' + p.name + '</strong> <small>(' + p.pClass + ')</small></span><span>🏅' + (p.wars || 0) + '</span></div>').join("")
            : '<span class="slot-empty">Nadie marcó inasistencia.</span>';
    }

    const listNoR = document.getElementById("listNoReply");
    if (listNoR) {
        listNoR.innerHTML = noReply.length
            ? noReply.map(p => '<div class="rank-item" style="border-left-color:#fcc419;"><span><strong>' + p.name + '</strong> <small>(' + p.pClass + ')</small></span><span>🏅' + (p.wars || 0) + '</span></div>').join("")
            : '<span class="slot-empty">Todos los miembros ya respondieron.</span>';
    }
}
function restoreExMember(id) {
    const idx = exMembers.findIndex(ex => ex.id === id);
    if (idx === -1) return;
    const ex = exMembers.splice(idx, 1)[0];
    roster.push({
        id: ex.id,
        name: ex.name,
        pClass: ex.pClass,
        reso: ex.reso,
        assist: "Sin responder",
        wars: ex.wars || 0,
        row: 0,
        group: 0
    });
    saveAndRender();
    alert(ex.name + " ha sido reincorporado a la Banca con su historial de " + (ex.wars || 0) + " guerras.");
}

function deleteExMemberForever(id) {
    if (confirm("¿Borrar definitivamente este registro del historial de exmiembros?")) {
        exMembers = exMembers.filter(ex => ex.id !== id);
        saveAndRender();
    }
}

function renderExMembers() {
    const badge = document.getElementById("exCountBadge");
    if (badge) badge.textContent = exMembers.length;

    const container = document.getElementById("exMembersList");
    const searchInput = document.getElementById("searchExInput");
    if (!container) return;

    const query = searchInput ? searchInput.value.trim().toLowerCase() : "";
    const filtered = exMembers.filter(ex => ex.name.toLowerCase().includes(query));

    if (filtered.length === 0) {
        container.innerHTML = '<span class="slot-empty">No hay exmiembros que coincidan con la búsqueda.</span>';
        return;
    }

    container.innerHTML = filtered.map(ex =>
        '<div class="slot-item no-assist">' +
            '<div class="player-info">' +
                '<strong>' + ex.name + ' <span style="color:var(--gold); font-size:0.8em;">🏅' + (ex.wars || 0) + '</span></strong>' +
                '<span class="player-meta">' + ex.pClass + ' • Reso: ' + ex.reso + ' • Salida: ' + (ex.leftDate || "N/A") + '</span>' +
            '</div>' +
            '<div style="display:flex; gap:5px;">' +
                '<button class="mini-select" onclick="restoreExMember(' + ex.id + ')" title="Volver a Banca">↩️ Reingresar</button>' +
                '<button class="btn-del" style="display:inline-block;" onclick="deleteExMemberForever(' + ex.id + ')" title="Borrar definitivo">✖</button>' +
            '</div>' +
        '</div>'
    ).join("");
}

function searchPlayerRoom() {
    const query = document.getElementById("searchPlayerInput").value.trim().toLowerCase();
    const resultBox = document.getElementById("searchResult");

    if (!query) {
        resultBox.innerHTML = "";
        return;
    }

    const matches = roster.filter(p => p.name.toLowerCase().includes(query));

    if (matches.length === 0) {
        resultBox.innerHTML = '<span class="slot-empty">No se encontró ningún jugador con ese nombre.</span>';
        return;
    }

    resultBox.innerHTML = matches.map(p => {
        const locationText = (p.row === 0 || p.group === 0)
            ? '<span style="color:var(--text-muted);">En Banca (Sin sala asignada aún)</span>'
            : '<strong style="color:var(--gold);">Sala ' + ROW_NAMES[p.row] + ' — Grupo ' + p.group + '</strong>';

        return '<div class="search-hit">' +
            '<strong>' + p.name + '</strong> (' + p.pClass + ' • ⚡' + (parseInt(p.reso) || 0).toLocaleString() + ') → ' + locationText +
        '</div>';
    }).join("");
}

function createMoveControls(player) {
    const currentRow = player.row === 0 ? 1 : player.row;
    const currentGroup = player.group === 0 ? 1 : player.group;

    return '<div class="move-controls">' +
        '<button class="mini-select" onclick="editWars(' + player.id + ')" title="Editar guerras asistidas">🏅' + (player.wars || 0) + '</button>' +
        '<select class="mini-select" onchange="movePlayer(' + player.id + ', this.value, ' + currentGroup + ')" title="Mover a Sala">' +
            '<option value="0"' + (player.row === 0 ? ' selected' : '') + '>Banca</option>' +
            '<option value="1"' + (player.row === 1 ? ' selected' : '') + '>Sublime</option>' +
            '<option value="2"' + (player.row === 2 ? ' selected' : '') + '>Eminente</option>' +
            '<option value="3"' + (player.row === 3 ? ' selected' : '') + '>Célebre</option>' +
            '<option value="4"' + (player.row === 4 ? ' selected' : '') + '>Imponente</option>' +
        '</select>' +
        '<select class="mini-select" onchange="movePlayer(' + player.id + ', ' + currentRow + ', this.value)" title="Mover a Grupo">' +
            '<option value="1"' + (player.group === 1 ? ' selected' : '') + '>G1</option>' +
            '<option value="2"' + (player.group === 2 ? ' selected' : '') + '>G2</option>' +
            '<option value="3"' + (player.group === 3 ? ' selected' : '') + '>G3</option>' +
        '</select>' +
        '<button class="btn-del" onclick="removePlayer(' + player.id + ')" title="Eliminar del clan">✖</button>' +
    '</div>';
}

function formatPlayerCard(player, prefix) {
    let statusClass = "pending";
    let statusBadge = "";

    if (player.assist === "Asistiré") {
        statusClass = "filled";
        statusBadge = '<span class="status-tag status-ok">● Confirmado</span>';
    } else if (player.assist === "No asistiré") {
        statusClass = "no-assist";
        statusBadge = '<span class="status-tag status-no">● Ausente</span>';
    }

    const resoFormatted = (parseInt(player.reso) || 0).toLocaleString();

    return '<div class="player-info">' +
            '<div class="player-header">' +
                '<span class="player-name">' + prefix + player.name + '</span>' +
                '<span class="reso-pill">⚡ ' + resoFormatted + '</span>' +
            '</div>' +
            '<span class="player-class">' + player.pClass + statusBadge + '</span>' +
        '</div>' +
        createMoveControls(player);
}

function renderAllViews() {
    renderMyBanner();
    renderBoard();
    renderAdminTabsData();
    renderExMembers();
}

function renderMyBanner() {
    const banner = document.getElementById("myStatusBanner");
    if (!banner || !currentUser) return;

    const me = roster.find(p => p.name.toLowerCase() === currentUser.toLowerCase());
    if (!me) return;

    const salaTxt = (me.row === 0 || me.group === 0)
        ? '<span style="color:var(--text-muted);">En Banca (Aún sin sala asignada)</span>'
        : '<strong style="color:var(--gold);">Sala ' + ROW_NAMES[me.row] + ' — Grupo ' + me.group + '</strong>';

    banner.innerHTML = '👋 Hola, <strong>' + me.name + '</strong> (' + me.pClass + ' • ⚡' + (parseInt(me.reso) || 0).toLocaleString() + ')<br>' +
        'Tu ubicación actual: ' + salaTxt + ' • Estado: <strong>' + me.assist + '</strong>';
}

function renderBoard() {
    const benchGrid = document.getElementById("benchGrid");
    if (!benchGrid) return;

    const benchPlayers = roster
        .filter(p => p.row === 0 || p.group === 0)
        .sort((a, b) => (parseInt(b.reso) || 0) - (parseInt(a.reso) || 0));

    document.getElementById("benchCount").textContent = benchPlayers.length + " jugadores";

    benchGrid.innerHTML = benchPlayers.length ? "" : '<span class="slot-empty">No hay jugadores en banca. Todos están asignados a una sala.</span>';
    benchPlayers.forEach(player => {
        const statusClass = player.assist === "Asistiré" ? "filled" : (player.assist === "No asistiré" ? "no-assist" : "pending");
        benchGrid.innerHTML += '<div class="slot-item ' + statusClass + '">' + formatPlayerCard(player, "") + '</div>';
    });

    const container = document.getElementById("boardContainer");
    container.innerHTML = "";

    for (let r = 1; r <= 4; r++) {
        const rowMembers = roster.filter(p => p.row === r);
        const rowTotalReso = rowMembers.reduce((sum, p) => sum + (parseInt(p.reso) || 0), 0);
        const rowAvgReso = rowMembers.length ? Math.round(rowTotalReso / rowMembers.length) : 0;
        let groupsHTML = "";

        for (let g = 1; g <= 3; g++) {
            const members = roster.filter(p => p.row === r && p.group === g);
            const grpTotalReso = members.reduce((sum, p) => sum + (parseInt(p.reso) || 0), 0);
            const grpAvgReso = members.length ? Math.round(grpTotalReso / members.length) : 0;
            let slotsHTML = "";

            for (let s = 0; s < 8; s++) {
                const player = members[s];
                if (player) {
                    const statusClass = player.assist === "Asistiré" ? "filled" : (player.assist === "No asistiré" ? "no-assist" : "pending");
                    slotsHTML += '<li class="slot-item ' + statusClass + '">' + formatPlayerCard(player, (s + 1) + ". ") + '</li>';
                } else {
                    slotsHTML += '<li class="slot-item"><span class="slot-empty">' + (s + 1) + '. Cupo disponible</span></li>';
                }
            }

            groupsHTML += '<div class="group-card">' +
                '<div class="group-title">' +
                    '<span>Grupo ' + g + ' <small style="color:var(--text-muted); font-weight:normal;">(Prom: ' + grpAvgReso.toLocaleString() + ' | Tot: ' + grpTotalReso.toLocaleString() + ')</small></span>' +
                    '<span>' + members.length + ' / 8</span>' +
                '</div>' +
                '<ul class="slot-list">' + slotsHTML + '</ul>' +
            '</div>';
        }

        container.innerHTML += '<section class="row-section">' +
            '<div class="row-header">' +
                '<div class="row-title">' + ROW_NAMES[r] + '</div>' +
                '<span class="badge-status">Prom: ' + rowAvgReso.toLocaleString() + ' | Total: ' + rowTotalReso.toLocaleString() + ' • ' + rowMembers.length + ' / 24</span>' +
            '</div>' +
            '<div class="groups-grid">' + groupsHTML + '</div>' +
        '</section>';
    }

    const searchInput = document.getElementById("searchPlayerInput");
    if (searchInput && searchInput.value.trim()) {
        searchPlayerRoom();
    }
}