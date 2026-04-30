const API_URL = 'http://localhost:3000/api';

// ── DOM Elements ──
const views = {
    login: document.getElementById('login-view'),
    app: document.getElementById('app-view')
};

const loginForm = document.getElementById('login-form');
const logoutBtn = document.getElementById('logout-btn');

const tasksList = document.getElementById('tasks-list');
const newTaskBtn = document.getElementById('new-task-btn');
const taskModal = document.getElementById('task-modal');
const taskForm = document.getElementById('task-form');
const closeBtns = document.querySelectorAll('.close-modal');

const filterBtns = document.querySelectorAll('.nav-links li');
const searchInput = document.getElementById('search-input');
const sortSelect = document.getElementById('sort-select');

// State
let state = {
    token: localStorage.getItem('token'),
    username: localStorage.getItem('username'),
    currentFilter: 'all',
    searchQuery: '',
    sortBy: 'created',
    tasks: []
};

// ── Init ──
function init() {
    if (state.token) {
        showApp();
        loadTasks();
        loadStats();
    } else {
        showLogin();
    }
}

function showLogin() {
    views.app.classList.remove('active');
    views.login.classList.add('active');
}

function showApp() {
    views.login.classList.remove('active');
    views.app.classList.add('active');
    document.getElementById('user-display-name').textContent = state.username;
    document.getElementById('user-avatar').textContent = state.username.substring(0, 2).toUpperCase();
}

// ── Auth Logic ──
loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;

    try {
        const res = await fetch(`${API_URL}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const data = await res.json();

        if (res.ok) {
            state.token = data.token;
            state.username = data.username;
            localStorage.setItem('token', data.token);
            localStorage.setItem('username', data.username);
            showToast('Login realizado com sucesso!', 'success');
            showApp();
            loadTasks();
            loadStats();
        } else {
            showToast(data.error, 'error');
        }
    } catch (err) {
        showToast('Erro ao conectar ao servidor.', 'error');
    }
});

logoutBtn.addEventListener('click', () => {
    state.token = null;
    state.username = null;
    localStorage.removeItem('token');
    localStorage.removeItem('username');
    showLogin();
});

// ── API Helpers ──
async function api(endpoint, options = {}) {
    const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
    };
    const res = await fetch(`${API_URL}${endpoint}`, { ...options, headers });
    if (res.status === 401) {
        logoutBtn.click();
        throw new Error('Unauthorized');
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
}

// ── Task Logic ──
async function loadTasks() {
    try {
        let url = `/tasks?sort=${state.sortBy}`;
        if (state.currentFilter !== 'all') url += `&status=${state.currentFilter}`;
        if (state.searchQuery) url += `&search=${encodeURIComponent(state.searchQuery)}`;

        const tasks = await api(url);
        state.tasks = tasks;
        renderTasks(tasks);
    } catch (err) {
        showToast('Erro ao carregar tarefas.', 'error');
    }
}

async function loadStats() {
    try {
        const stats = await api('/stats');
        document.getElementById('badge-total').textContent = stats.total;
        document.getElementById('badge-pending').textContent = stats.pending;
        document.getElementById('badge-progress').textContent = stats.in_progress;
        document.getElementById('badge-completed').textContent = stats.completed;
        document.getElementById('stat-overdue').textContent = stats.overdue;
        document.getElementById('stat-p1').textContent = stats.p1;
    } catch (err) {}
}

function renderTasks(tasks) {
    tasksList.innerHTML = '';
    
    if (tasks.length === 0) {
        tasksList.innerHTML = `
            <div class="empty-state">
                <i class="fa-regular fa-folder-open"></i>
                <h3>Nenhuma tarefa encontrada</h3>
                <p>Crie uma nova tarefa para começar a se organizar.</p>
            </div>
        `;
        return;
    }

    tasks.forEach(task => {
        const isCompleted = task.status === 'completed';
        const card = document.createElement('div');
        card.className = `task-card glass ${isCompleted ? 'completed' : ''}`;
        
        let priorityLabel = task.priority;
        let priorityName = task.priority === 'P1' ? 'Alta' : task.priority === 'P2' ? 'Média' : 'Baixa';

        const date = new Date(task.due_date + 'T00:00:00').toLocaleDateString('pt-BR');

        card.innerHTML = `
            <div class="task-info">
                <div class="task-checkbox" onclick="toggleTaskStatus(${task.id}, '${task.status}')">
                    <i class="fa-solid fa-check"></i>
                </div>
                <div class="task-details">
                    <h3>${task.name}</h3>
                    ${task.description ? `<p>${task.description}</p>` : ''}
                    <div class="task-meta">
                        <span class="task-tag priority-${task.priority}">
                            <i class="fa-solid fa-flag"></i> ${priorityName}
                        </span>
                        <span class="task-tag">
                            <i class="fa-regular fa-calendar"></i> ${date}
                        </span>
                        <span class="task-tag">
                            <i class="fa-solid fa-spinner"></i> 
                            ${task.status === 'pending' ? 'Pendente' : task.status === 'in_progress' ? 'Em Andamento' : 'Concluída'}
                        </span>
                    </div>
                </div>
            </div>
            <div class="task-actions">
                <button class="btn-icon" onclick="editTask(${task.id})"><i class="fa-solid fa-pen"></i></button>
                <button class="btn-icon delete" onclick="deleteTask(${task.id})"><i class="fa-solid fa-trash"></i></button>
            </div>
        `;
        tasksList.appendChild(card);
    });
}

// ── Actions ──
async function toggleTaskStatus(id, currentStatus) {
    const newStatus = currentStatus === 'completed' ? 'pending' : 'completed';
    try {
        await api(`/tasks/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ status: newStatus })
        });
        loadTasks();
        loadStats();
    } catch (err) {
        showToast('Erro ao atualizar status.', 'error');
    }
}

async function deleteTask(id) {
    if (!confirm('Tem certeza que deseja excluir esta tarefa?')) return;
    try {
        await api(`/tasks/${id}`, { method: 'DELETE' });
        showToast('Tarefa excluída!', 'success');
        loadTasks();
        loadStats();
    } catch (err) {
        showToast('Erro ao excluir.', 'error');
    }
}

async function editTask(id) {
    const task = state.tasks.find(t => t.id === id);
    if (!task) return;

    document.getElementById('modal-title').textContent = 'Editar Tarefa';
    document.getElementById('task-id').value = task.id;
    document.getElementById('task-name').value = task.name;
    document.getElementById('task-desc').value = task.description;
    document.getElementById('task-priority').value = task.priority;
    document.getElementById('task-due').value = task.due_date;
    
    document.getElementById('status-group').style.display = 'block';
    document.getElementById('task-status').value = task.status;

    taskModal.classList.add('active');
}

// ── Modal & Form ──
newTaskBtn.addEventListener('click', () => {
    document.getElementById('modal-title').textContent = 'Nova Tarefa';
    taskForm.reset();
    document.getElementById('task-id').value = '';
    
    // Default data para hoje
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('task-due').value = today;

    document.getElementById('status-group').style.display = 'none';
    taskModal.classList.add('active');
});

closeBtns.forEach(btn => {
    btn.addEventListener('click', () => taskModal.classList.remove('active'));
});

taskForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const id = document.getElementById('task-id').value;
    const taskData = {
        name: document.getElementById('task-name').value,
        description: document.getElementById('task-desc').value,
        priority: document.getElementById('task-priority').value,
        due_date: document.getElementById('task-due').value
    };

    if (id) {
        taskData.status = document.getElementById('task-status').value;
    }

    try {
        if (id) {
            await api(`/tasks/${id}`, { method: 'PUT', body: JSON.stringify(taskData) });
            showToast('Tarefa atualizada!', 'success');
        } else {
            await api('/tasks', { method: 'POST', body: JSON.stringify(taskData) });
            showToast('Tarefa criada!', 'success');
        }
        taskModal.classList.remove('active');
        loadTasks();
        loadStats();
    } catch (err) {
        showToast(err.message, 'error');
    }
});

// ── Filters & Search ──
filterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        filterBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.currentFilter = btn.dataset.filter;
        loadTasks();
    });
});

let searchTimeout;
searchInput.addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
        state.searchQuery = e.target.value;
        loadTasks();
    }, 300);
});

sortSelect.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    loadTasks();
});

// ── Toast System ──
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    const icon = type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-circle-exclamation' : 'fa-info-circle';
    
    toast.innerHTML = `
        <i class="fa-solid ${icon}"></i>
        <span>${message}</span>
    `;
    
    container.appendChild(toast);
    
    setTimeout(() => {
        toast.style.animation = 'fadeOut 0.3s ease forwards';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// Start
init();
