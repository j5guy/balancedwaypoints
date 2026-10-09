(function () {
    const tbody = document.getElementById('projects-tbody');
    if (!tbody) return;
    const errorBox = document.getElementById('projects-error');
    const form = document.getElementById('project-form');
    const nameInput = document.getElementById('project-name');
    let editingId = null;

    function showError(err) {
        errorBox.textContent = (err && err.message) || 'Something went wrong';
        errorBox.hidden = false;
    }
    function clearError() { errorBox.hidden = true; }

    function openForm(project) {
        editingId = project ? project.id : null;
        nameInput.value = project ? project.name : '';
        form.hidden = false;
        nameInput.focus();
    }
    function closeForm() {
        editingId = null;
        form.hidden = true;
    }

    function button(label, className, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn ${className} btn-sm`;
        b.textContent = label;
        b.addEventListener('click', onClick);
        return b;
    }

    function render(projects) {
        tbody.innerHTML = '';
        if (!projects.length) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 3;
            td.className = 'muted';
            td.textContent = 'No projects yet.';
            tr.appendChild(td);
            tbody.appendChild(tr);
            return;
        }
        projects.forEach((project) => {
            const tr = document.createElement('tr');
            const nameTd = document.createElement('td');
            nameTd.textContent = project.name;
            const statusTd = document.createElement('td');
            statusTd.textContent = project.archived ? 'Archived' : 'Active';
            const actionsTd = document.createElement('td');
            actionsTd.append(
                button('Rename', 'btn-secondary', () => openForm(project)),
                ' ',
                button(project.archived ? 'Unarchive' : 'Archive', 'btn-secondary', async () => {
                    clearError();
                    try {
                        await window.BWApi.apiFetch(`/api/projects/${project.id}`, { method: 'PUT', body: { archived: !project.archived } });
                        await load();
                    } catch (err) { showError(err); }
                }),
                ' ',
                button('Delete', 'btn-danger', async () => {
                    if (!confirm(`Delete "${project.name}"? Transactions that used it stay, but lose this project.`)) return;
                    clearError();
                    try {
                        await window.BWApi.apiFetch(`/api/projects/${project.id}`, { method: 'DELETE' });
                        await load();
                    } catch (err) { showError(err); }
                })
            );
            tr.append(nameTd, statusTd, actionsTd);
            tbody.appendChild(tr);
        });
    }

    async function load() {
        try {
            const { projects } = await window.BWApi.apiFetch('/api/projects?includeArchived=true');
            render(projects);
        } catch (err) {
            showError(err);
        }
    }

    document.getElementById('new-project-btn').addEventListener('click', () => openForm(null));
    document.getElementById('cancel-project-btn').addEventListener('click', closeForm);
    document.getElementById('save-project-btn').addEventListener('click', async () => {
        clearError();
        const name = nameInput.value.trim();
        if (!name) return showError(new Error('Enter a name'));
        try {
            if (editingId) {
                await window.BWApi.apiFetch(`/api/projects/${editingId}`, { method: 'PUT', body: { name } });
            } else {
                await window.BWApi.apiFetch('/api/projects', { method: 'POST', body: { name } });
            }
            closeForm();
            await load();
        } catch (err) {
            showError(err);
        }
    });
    nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') document.getElementById('save-project-btn').click();
    });

    load();
})();
