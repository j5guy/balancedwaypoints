const mongoose = require('mongoose');

// A pending "set a new password" link. Only the SHA-256 of the token is stored,
// so a copy of the database can't be used to reset anyone's password. Rows
// delete themselves shortly after expiring (TTL index below).
const passwordResetSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    // 'self' = the person asked for it on the forgot-password page;
    // 'admin' = an administrator generated the link (Admin > Users).
    createdBy: { type: String, enum: ['self', 'admin'], default: 'self' }
}, { timestamps: true });

passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
passwordResetSchema.index({ user: 1 });

module.exports = mongoose.model('PasswordReset', passwordResetSchema);
