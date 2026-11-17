const mongoose = require('mongoose');

const tagSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: [150, 'Name must be 150 characters or fewer'] }
}, { timestamps: true });

tagSchema.index({ owner: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Tag', tagSchema);
// The longest a tag name may be when it is typed in (the Tags page and a rule's "Add tag"). The schema allows more, since tags
// made before this limit was shared by rules can be longer.
module.exports.MAX_NAME_LENGTH = 40;
