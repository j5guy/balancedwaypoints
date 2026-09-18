(function () {
    const link = document.getElementById('update-available-link');
    const overlay = document.getElementById('update-info-overlay');
    if (!link || !overlay) return; // no update available on this render — footer.ejs skips both

    link.addEventListener('click', function (e) {
        e.preventDefault();
        overlay.hidden = false;
    });

    document.getElementById('update-info-close-btn').addEventListener('click', function () {
        overlay.hidden = true;
    });
})();
