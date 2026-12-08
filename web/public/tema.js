(function () {
  var talalat = document.cookie.match(/(?:^|; )tema=([1-5])/);
  if (talalat) document.documentElement.setAttribute('data-tema', talalat[1]);
})();
