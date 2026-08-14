'use strict';

const params = new URLSearchParams(window.location.search);
const message = params.get('message');
const tone = params.get('tone') === 'lunch' ? 'lunch' : 'encourage';
const toast = document.getElementById('toast');
toast.dataset.tone = tone;
if (message) document.getElementById('message').textContent = message.slice(0, 80);
