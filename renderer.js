const { ipcRenderer } = require('electron');
const config = require('./config');
const axios = require('axios');

// Elementos del DOM
const content = document.getElementById('content');
const loadingMessage = document.getElementById('loadingMessage');
const minimizeBtn = document.getElementById('minimize-btn');
const closeBtn = document.getElementById('close-btn');
const gameSelect = document.getElementById('gameSelect');
const refreshBtn = document.getElementById('refreshBtn');

// Variables globales
let gamesList = [];
let currentGameId = '';

// Manejar los botones de la ventana
minimizeBtn.addEventListener('click', () => {
    ipcRenderer.send('minimize-app');
});

closeBtn.addEventListener('click', () => {
    ipcRenderer.send('close-app');
});

// Función para cargar los logros desde la API de Steam
async function loadSteamAchievements(gameId) {
    if (!gameId) {
        const errorMsg = 'No se proporcionó un ID de juego válido';
        console.error(errorMsg);
        showError('Error', errorMsg);
        throw new Error(errorMsg);
    }
    
    console.log(`Cargando logros para el juego con ID: ${gameId}`);
    
    try {
        // Obtener el ID de Steam64 del perfil (ya debería ser un SteamID64 numérico)
        const steamId = config.STEAM_USER_ID;
        
        if (!steamId || isNaN(steamId)) {
            const errorMsg = 'El ID de Steam no es válido. Asegúrate de configurar un SteamID64 numérico en config.js';
            console.error(errorMsg);
            throw new Error(errorMsg);
        }
        
        console.log(`Usando SteamID64: ${steamId}`);
        
        // Verificar que el ID del juego sea numérico
        if (isNaN(gameId)) {
            const errorMsg = `El ID del juego (${gameId}) no es válido`;
            console.error(errorMsg);
            throw new Error(errorMsg);
        }
        
        // Convertir el ID del juego a número para asegurarnos
        const numericGameId = parseInt(gameId, 10);
        
        // Obtener información del juego para mostrar en los logs
        const selectedGame = gamesList.find(g => g.appId === gameId);
        const gameName = selectedGame ? selectedGame.name : `Juego (ID: ${numericGameId})`;
        
        console.log(`Cargando logros para: ${gameName} (ID: ${numericGameId})`);
        
        // Mostrar mensaje de carga con el nombre del juego
        showLoading(`Cargando logros de ${gameName}...`);
        
        // Verificar si el perfil es público
        try {
            const playerSummary = await axios.get(
                'https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/',
                {
                    params: {
                        key: config.STEAM_API_KEY,
                        steamids: steamId
                    },
                    timeout: 10000
                }
            );
            
            const player = playerSummary.data.response.players[0];
            console.log('Estado del perfil:', player.communityvisibilitystate === 3 ? 'Público' : 'Privado');
            
            if (player.communityvisibilitystate !== 3) {
                throw new Error('Tu perfil de Steam no es público. Por favor, configura tu perfil como público en la configuración de privacidad de Steam.');
            }
        } catch (error) {
            console.warn('No se pudo verificar el estado del perfil:', error.message);
            // Continuamos de todos modos, ya que algunos juegos pueden mostrar logros incluso si el perfil no es completamente público
        }
        
        // Obtener el esquema de logros del juego primero
        const schemaResponse = await axios.get(
            'https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/',
            {
                params: {
                    key: config.STEAM_API_KEY,
                    appid: numericGameId,
                    l: 'spanish'
                },
                timeout: 10000
            }
        );

        // Verificar si el juego tiene logros
        const hasAchievements = schemaResponse.data?.game?.availableGameStats?.achievements?.length > 0;
        
        if (!hasAchievements) {
            const gameName = selectedGame ? selectedGame.name : `(ID: ${numericGameId})`;
            throw new Error(`El juego ${gameName} no tiene logros disponibles en Steam o no se pueden obtener.`);
        }
        
        console.log('Esquema de logros obtenido correctamente');

        // Ahora obtener los logros del jugador
        const playerAchievements = await (async () => {
            try {
                const response = await axios.get(
                    'https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/',
                    {
                        params: {
                            key: config.STEAM_API_KEY,
                            steamid: steamId,
                            appid: numericGameId,
                            l: 'spanish'
                        },
                        timeout: 10000
                    }
                );
                
                console.log('Respuesta de logros del jugador recibida');
                return response;
                } catch (error) {
                    console.error('Error al obtener logros del jugador:', {
                        status: error.response?.status,
                        statusText: error.response?.statusText,
                        data: error.response?.data,
                        message: error.message
                    });
                    
                    // Manejar diferentes tipos de errores
                    if (error.response?.status === 400) {
                        // Verificar si el perfil es privado
                        const isPrivate = await checkIfProfileIsPrivate(steamId);
                        if (isPrivate) {
                            throw new Error('Tu perfil de Steam es privado. Por favor, configura tu perfil como público para ver los logros.');
                        }
                        
                        // Verificar si el juego tiene logros
                        try {
                            const gameSchema = await axios.get(
                                'https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/',
                                {
                                    params: {
                                        key: config.STEAM_API_KEY,
                                        appid: numericGameId,
                                        l: 'spanish'
                                    },
                                    timeout: 5000
                                }
                            );
                            
                            const hasAchievements = gameSchema.data?.game?.availableGameStats?.achievements?.length > 0;
                            if (!hasAchievements) {
                                const gameName = selectedGame ? `"${selectedGame.name}"` : `(ID: ${numericGameId})`;
                                throw new Error(`El juego ${gameName} no tiene logros disponibles en Steam.`);
                            }
                        } catch (schemaError) {
                            console.warn('No se pudo verificar los logros del juego:', schemaError.message);
                        }
                        
                        // Si no es privado, es probable que el juego no tenga logros
                        throw new Error('No se pudieron cargar los logros. Este juego podría no tener logros disponibles o tu perfil no tiene acceso a ellos.');
                    }
                    
                    throw new Error(`Error al cargar los logros: ${error.response?.data?.message || error.message}`);
                }
            })();
        
        console.log('Respuestas de la API recibidas correctamente');
        
        // Verificar si se obtuvieron los logros del jugador
        if (!playerAchievements.data || !playerAchievements.data.playerstats || !playerAchievements.data.playerstats.achievements) {
            throw new Error('No se encontraron datos de logros para este juego. Asegúrate de que el perfil sea público y que el juego tenga logros.');
        }
        
        // Actualizar el título de la ventana con el nombre del juego
        const game = gamesList.find(g => g.appId === gameId);
        if (game) {
            const titleElement = document.querySelector('.title');
            if (titleElement) {
                document.title = `PlatinIT - ${game.name}`;
                titleElement.textContent = game.name;
            }
        }
        
        // Procesar y mostrar los logros
        const achievements = playerAchievements.data.playerstats.achievements;
        const schema = schemaResponse.data.game.availableGameStats.achievements || [];
        
        console.log(`Mostrando ${achievements.length} logros`);
        console.log('Datos del esquema de logros:', JSON.stringify(schema, null, 2));
        
        // Crear un mapa de logros para facilitar la búsqueda
        const achievementMap = {};
        schema.forEach(ach => {
            achievementMap[ach.name] = {
                displayName: ach.displayName,
                description: ach.description,
                icon: ach.icon || '🏆',
                iconGray: ach.icongray || '🏆',
                hidden: ach.hidden || 0
            };
        });
        
        // Asegurarse de que todos los logros tengan la información necesaria
        const processedAchievements = achievements.map(ach => {
            const achInfo = achievementMap[ach.apiname] || {
                displayName: ach.apiname,
                description: 'Descripción no disponible',
                icon: '00000000000000000000000000000000',
                icongray: '00000000000000000000000000000000',
                hidden: 0
            };
            
            return {
                ...ach,
                displayName: achInfo.displayName || ach.apiname,
                description: achInfo.description || 'Sin descripción',
                icon: achInfo.icon,
                icongray: achInfo.icongray || achInfo.icon,
                hidden: achInfo.hidden || 0,
                appid: numericGameId
            };
        });
        
        displayAchievements(processedAchievements, schema);
        
    } catch (error) {
        console.error('Error al cargar los logros:', error);
        
        // Mostrar mensaje de error detallado
        let errorMessage = error.message || 'Error desconocido al cargar los logros';
        let errorDetails = '';
        
        if (error.response) {
            // Error de respuesta de la API
            errorDetails = `
                <div class="error-details">
                    <p><strong>Código de estado:</strong> ${error.response.status}</p>
                    <p><strong>Respuesta del servidor:</strong></p>
                    <pre>${JSON.stringify(error.response.data, null, 2)}</pre>
                </div>
            `;
        }
        
        showError(
            'Error al cargar los logros',
            `
                <p>${errorMessage}</p>
                <p>Por favor, verifica lo siguiente:</p>
                <ul>
                    <li>Tu perfil de Steam es público (puedes verificarlo <a href="https://steamcommunity.com/my/edit/settings" target="_blank">aquí</a>)</li>
                    <li>El ID del juego (${gameId}) es correcto</li>
                    <li>El juego tiene logros desbloqueables</li>
                    <li>La API Key de Steam es válida</li>
                </ul>
                ${errorDetails}
            `
        );
    }
}

// Función para mostrar los logros en la interfaz
function displayAchievements(achievements) {
    // Limpiar el contenido de carga
    content.innerHTML = '';

    // Mostrar los logros
    achievements.forEach(ach => {
        const unlockDate = ach.achieved ? new Date(ach.unlocktime * 1000).toLocaleDateString() : null;
        // Get the appropriate icon URL based on achievement status
        let imageUrl = ach.achieved ? (ach.icon || '') : (ach.icongray || ach.icon || '');
        
        // If we don't have a valid URL, use a default image
        const defaultIcon = 'https://community.cloudflare.steamstatic.com/public/shared/images/achievements/default_achievement_icon.jpg';
        
        // Create the achievement element
        const achievementEl = document.createElement('div');
        achievementEl.className = `achievement ${ach.achieved ? 'unlocked' : 'locked'}`;
        achievementEl.innerHTML = `
            <div class="achievement-icon">
                <img src="${imageUrl || defaultIcon}" 
                     onerror="this.onerror=null; this.src='${defaultIcon}'"
                     alt="${ach.displayName || 'Logro'}" 
                     loading="lazy">
            </div>
            <div class="achievement-info">
                <div class="achievement-name">${ach.displayName || ach.apiname || 'Logro sin nombre'}</div>
                <div class="achievement-desc">${ach.description || 'Sin descripción disponible'}</div>
                ${unlockDate ? `<div class="achievement-date">Desbloqueado: ${unlockDate}</div>` : ''}
            </div>
        `;
        content.appendChild(achievementEl);
    });
    
    // Si no hay logros, mostrar un mensaje
    if (achievements.length === 0) {
        content.innerHTML = `
            <div class="no-achievements">
                <p>No se encontraron logros para este juego.</p>
                <p>Puede que el juego no tenga logros o que no los hayas desbloqueado aún.</p>
            </div>
        `;
    }
}

// Cargar la lista de juegos cuando la ventana esté lista
document.addEventListener('DOMContentLoaded', () => {
    // Configurar el manejador de eventos para el selector de juegos
    gameSelect.addEventListener('change', (e) => {
        console.log('Evento change detectado en el selector de juegos');
        console.log('Valor seleccionado:', e.target.value);
        
        const selectedGameId = e.target.value;
        if (selectedGameId) {
            console.log('Juego seleccionado:', selectedGameId);
            currentGameId = selectedGameId;
            
            // Verificar si gamesList está definido y tiene elementos
            console.log('gamesList length:', gamesList ? gamesList.length : 'no definido');
            if (!gamesList || gamesList.length === 0) {
                console.error('La lista de juegos está vacía o no está definida');
                showError('Error', 'No se encontraron juegos en la biblioteca');
                return;
            }
            
            // Encontrar el juego seleccionado para obtener más información
            const selectedGame = gamesList.find(game => game.appId === selectedGameId);
            
            if (selectedGame) {
                console.log('Información del juego seleccionado:', {
                    name: selectedGame.name,
                    appId: selectedGame.appId,
                    installed: selectedGame.installed,
                    libraryPath: selectedGame.libraryPath
                });
                
                // Mostrar mensaje de carga
                showLoading(`Cargando logros de ${selectedGame.name}...`);
                
                // Cargar los logros del juego
                console.log('Iniciando carga de logros...');
                loadSteamAchievements(selectedGameId)
                    .then(() => console.log('Logros cargados exitosamente'))
                    .catch(error => {
                        console.error('Error al cargar logros:', error);
                        showError('Error al cargar logros', error.message || 'Error desconocido');
                    });
            } else {
                const errorMsg = `No se pudo encontrar el juego seleccionado (ID: ${selectedGameId}) en la lista de juegos`;
                console.error(errorMsg);
                console.log('Juegos disponibles:', gamesList.map(g => `${g.name} (${g.appId})`));
                showError('Error', errorMsg);
            }
        } else {
            console.log('No se seleccionó ningún juego (valor vacío)');
            // Mostrar mensaje de selección de juego
            content.innerHTML = `
                <div class="loading">
                    <p>Selecciona un juego de la lista para ver sus logros.</p>
                    <p>Se encontraron ${gamesList ? gamesList.length : 0} juegos en tu biblioteca de Steam.</p>
                </div>`;
        }
    });
    
    // Manejar el botón de actualizar
    refreshBtn.addEventListener('click', () => {
        console.log('Actualizando lista de juegos...');
        if (currentGameId) {
            loadSteamAchievements(currentGameId);
        } else {
            loadInstalledGames();
        }
    });

    // Cargar los juegos instalados
    console.log('Cargando juegos instalados...');
    loadInstalledGames();
});

// Cargar la lista de juegos de la biblioteca
async function loadInstalledGames() {
    try {
        console.log('Iniciando carga de la biblioteca de juegos...');
        showLoading('Buscando juegos en tu biblioteca de Steam...');
        
        // Limpiar la lista actual
        gamesList = [];
        updateGameSelector(); // Limpiar el selector
        
        console.log('Solicitando lista de juegos al proceso principal...');
        
        // Obtener la lista de juegos del proceso principal con un timeout
        const games = await Promise.race([
            ipcRenderer.invoke('get-installed-games'),
            new Promise((_, reject) => 
                setTimeout(() => reject(new Error('Tiempo de espera agotado al cargar la biblioteca de juegos')), 15000)
            )
        ]);
        
        console.log('Respuesta recibida del proceso principal:', games);
        
        if (!games) {
            throw new Error('No se recibió respuesta del proceso principal');
        }
        
        if (!Array.isArray(games)) {
            console.error('La respuesta no es un array:', games);
            throw new Error('Formato de datos inválido recibido del proceso principal');
        }
        
        console.log(`Se recibieron ${games.length} juegos del proceso principal`);
        
        // Filtrar juegos sin ID o con ID 0
        const validGames = games.filter(game => game.appId && game.appId !== '0');
        
        if (validGames.length === 0) {
            console.warn('No se encontraron juegos en la biblioteca.');
            showError('No se encontraron juegos', 'No se encontraron juegos en tu biblioteca de Steam. Asegúrate de que Steam esté instalado y tengas juegos en tu cuenta.');
            return;
        }
        
        // Asignar y ordenar la lista de juegos
        gamesList = [...validGames].sort((a, b) => a.name.localeCompare(b.name));
        
        console.log(`Se encontraron ${gamesList.length} juegos en la biblioteca`);
        
        // Actualizar el selector
        updateGameSelector();
        
        // Mostrar el selector de juegos
        const content = document.getElementById('content');
        if (content) {
            console.log('Mostrando selector de juegos');
            const installedCount = gamesList.filter(g => g.installed).length;
            content.innerHTML = `
                <div class="game-selection">
                    <h2>Tu biblioteca de Steam</h2>
                    <p>Se encontraron ${gamesList.length} juegos (${installedCount} instalados)</p>
                    <p>Selecciona un juego de la lista para ver sus logros.</p>
                </div>
            `;
        }
    } catch (error) {
        console.error('Error en loadInstalledGames:', error);
        const errorDetails = {
            message: error.message,
            stack: error.stack,
            name: error.name,
            gamesList: gamesList ? gamesList.length : 0,
            currentGameId: currentGameId || 'No definido'
        };
        
        showError(
            'Error al cargar los juegos', 
            errorDetails.message
        );
    }
}

// Actualizar el selector de juegos
function updateGameSelector() {
    console.log('Actualizando selector de juegos con', gamesList.length, 'juegos');
    
    // Limpiar el selector
    gameSelect.innerHTML = '<option value="">Selecciona un juego...</option>';
    
    if (!gamesList || gamesList.length === 0) {
        console.warn('No hay juegos para mostrar en el selector');
        return;
    }
    
    // Ordenar los juegos por nombre
    const sortedGames = [...gamesList].sort((a, b) => a.name.localeCompare(b.name));
    
    // Agregar cada juego al selector
    sortedGames.forEach(game => {
        try {
            if (!game || !game.appId || !game.name) {
                console.warn('Juego inválido:', game);
                return;
            }
            
            const option = document.createElement('option');
            option.value = game.appId;
            option.textContent = game.name;
            
            if (game.appId === currentGameId) {
                option.selected = true;
            }
            
            gameSelect.appendChild(option);
            console.log('Juego agregado al selector:', game.name, '(ID:', game.appId + ')');
        } catch (error) {
            console.error('Error al agregar juego al selector:', error, 'Juego:', game);
        }
    });
    
    console.log('Selector actualizado con', gameSelect.options.length - 1, 'juegos');
}

// Función para verificar si un perfil es privado
async function checkIfProfileIsPrivate(steamId) {
    try {
        const response = await axios.get(
            'https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/',
            {
                params: {
                    key: config.STEAM_API_KEY,
                    steamids: steamId
                },
                timeout: 10000
            }
        );
        
        const player = response.data?.response?.players?.[0];
        if (!player) return true; // Si no se puede obtener la información, asumimos que es privado
        
        // communityvisibilitystate: 3 = Público, 1 = Privado
        return player.communityvisibilitystate !== 3;
    } catch (error) {
        console.warn('Error al verificar la privacidad del perfil:', error.message);
        return true; // En caso de error, asumimos que es privado
    }
}

// Mostrar mensaje de carga
function showLoading(message) {
    console.log('Mostrando mensaje de carga:', message);
    const content = document.getElementById('content');
    if (content) {
        content.innerHTML = `
            <div class="loading">
                <div class="spinner"></div>
                <p>${message}</p>
                <p class="small">Esto puede tomar unos segundos...</p>
            </div>`;
    } else {
        console.error('No se pudo encontrar el elemento con ID "content"');
    }
}

// Mostrar mensaje de error
function showError(message, details = '') {
    console.error('Mostrando error:', message, 'Detalles:', details);
    
    const errorDiv = document.createElement('div');
    errorDiv.className = 'error-message';
    
    // Crear un mensaje de error más detallado
    let errorHTML = `
        <h3>Error</h3>
        <p>${message}</p>
    `;
    
    // Agregar detalles si están disponibles
    if (details) {
        errorHTML += `
            <div class="error-details">
                <h4>Detalles del error:</h4>
                <pre>${JSON.stringify(details, null, 2)}</pre>
            </div>
        `;
    }
    
    // Agregar información de depuración
    errorHTML += `
        <div class="debug-info">
            <h4>Información de depuración:</h4>
            <p>Navegador: ${navigator.userAgent}</p>
            <p>Plataforma: ${navigator.platform}</p>
            <p>Hora: ${new Date().toISOString()}</p>
        </div>
    `;
    
    errorDiv.innerHTML = errorHTML;
    
    // Limpiar el contenido anterior y mostrar el error
    content.innerHTML = '';
    content.appendChild(errorDiv);
    
    // Desplazarse al inicio para ver el mensaje de error
    window.scrollTo(0, 0);
}

// Permitir arrastrar la ventana desde cualquier parte
let isDragging = false;
let offset = { x: 0, y: 0 };

// Manejadores para el arrastre de la ventana
document.addEventListener('mousedown', (e) => {
    if (e.target.closest('.title-bar')) {
        isDragging = true;
        offset.x = e.clientX;
        offset.y = e.clientY;
    }
});

document.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    
    const { remote } = require('electron');
    const win = remote.getCurrentWindow();
    const [x, y] = win.getPosition();
    
    win.setPosition(x + e.clientX - offset.x, y + e.clientY - offset.y);
    offset.x = e.clientX;
    offset.y = e.clientY;
});

document.addEventListener('mouseup', () => {
    isDragging = false;
});
