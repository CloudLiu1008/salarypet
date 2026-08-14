// reward.js - Reward window renderer logic
async function init() {
  const imgPath = await window.rewardAPI.getRewardImagePath();
  const qrImage = document.getElementById('qrImage');
  const placeholder = document.getElementById('placeholder');

  if (imgPath) {
    qrImage.src = imgPath;
    qrImage.classList.remove('hidden');
    qrImage.onerror = () => {
      qrImage.classList.add('hidden');
      placeholder.classList.add('show');
    };
  } else {
    qrImage.classList.add('hidden');
    placeholder.classList.add('show');
  }
}

init();
