-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Gép: 127.0.0.1
-- Létrehozás ideje: 2026. Nov 30. 19:03
-- Kiszolgáló verziója: 10.4.32-MariaDB
-- PHP verzió: 8.2.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Adatbázis: `raktar`
--

-- --------------------------------------------------------

--
-- Tábla szerkezet ehhez a táblához `ceg`
--

CREATE TABLE `ceg` (
  `id` int(10) UNSIGNED NOT NULL,
  `nev` varchar(120) NOT NULL,
  `azonosito` varchar(40) NOT NULL,
  `jelszo` varchar(255) NOT NULL,
  `adoszam` varchar(20) NOT NULL,
  `szekhely` varchar(160) NOT NULL,
  `telefon` varchar(30) NOT NULL,
  `email` varchar(120) NOT NULL,
  `kapcsolattarto` varchar(80) NOT NULL,
  `keszletfigyeles` tinyint(1) NOT NULL DEFAULT 1,
  `elorejelzes_nap` tinyint(3) UNSIGNED NOT NULL DEFAULT 14,
  `webshop_lathato` tinyint(1) NOT NULL DEFAULT 1,
  `webshop_egyeztetes` datetime DEFAULT NULL,
  `letrehozva` datetime NOT NULL DEFAULT current_timestamp()
) ;

--
-- A tábla adatainak kiíratása `ceg`
--

INSERT INTO `ceg` (`id`, `nev`, `azonosito`, `jelszo`, `adoszam`, `szekhely`, `telefon`, `email`, `kapcsolattarto`, `keszletfigyeles`, `elorejelzes_nap`, `webshop_lathato`, `webshop_egyeztetes`, `letrehozva`) VALUES
(2, 'Északi Raktár Kft.', 'ESZAKI', '$2b$10$ss3/pQrBaiXVucuaBWpHWOJNoYubI94JKcVRhrS5B9UaXZs74h.qu', '12345678-2-42', '9024 Győr, Ipari út 8.', '+36 30 123 4567', 'anna.kis@eszaki-raktar.hu', 'Kis Anna', 1, 14, 1, NULL, '2026-11-26 20:04:33');

-- --------------------------------------------------------

--
-- Tábla szerkezet ehhez a táblához `cikk`
--

CREATE TABLE `cikk` (
  `id` int(10) UNSIGNED NOT NULL,
  `ceg_id` int(10) UNSIGNED NOT NULL,
  `nev` varchar(120) NOT NULL,
  `cikkszam` varchar(40) NOT NULL,
  `vonalkod` varchar(40) NOT NULL,
  `kod` varchar(60) NOT NULL,
  `mertekegyseg` enum('db','doboz','par','meter') NOT NULL DEFAULT 'db',
  `minimum` int(10) UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_hungarian_ci;

-- --------------------------------------------------------

--
-- Tábla szerkezet ehhez a táblához `felhasznalo`
--

CREATE TABLE `felhasznalo` (
  `id` int(10) UNSIGNED NOT NULL,
  `ceg_id` int(10) UNSIGNED NOT NULL,
  `nev` varchar(80) NOT NULL,
  `felhasznalonev` varchar(40) NOT NULL,
  `jelszo` varchar(255) NOT NULL,
  `szerep` enum('fofiok','raktaros','kiszedo') NOT NULL,
  `tema` tinyint(3) UNSIGNED NOT NULL DEFAULT 1,
  `kod` varchar(60) NOT NULL,
  `aktiv` tinyint(1) NOT NULL DEFAULT 1,
  `utolso_belepes` datetime DEFAULT NULL,
  `jog_adminisztracio` tinyint(1) NOT NULL DEFAULT 0,
  `jog_bevetel` tinyint(1) NOT NULL DEFAULT 0,
  `jog_kiszedes` tinyint(1) NOT NULL DEFAULT 0,
  `jog_cikk` tinyint(1) NOT NULL DEFAULT 0,
  `jog_kimutatas` tinyint(1) NOT NULL DEFAULT 0,
  `jog_keszletfigyeles` tinyint(1) NOT NULL DEFAULT 0,
  `jog_leltar` tinyint(1) NOT NULL DEFAULT 0
) ;

--
-- A tábla adatainak kiíratása `felhasznalo`
--

INSERT INTO `felhasznalo` (`id`, `ceg_id`, `nev`, `felhasznalonev`, `jelszo`, `szerep`, `tema`, `kod`, `aktiv`, `utolso_belepes`, `jog_adminisztracio`, `jog_bevetel`, `jog_kiszedes`, `jog_cikk`, `jog_kimutatas`, `jog_keszletfigyeles`, `jog_leltar`) VALUES
(3, 2, 'Kis Anna', 'kulcs', '$2b$10$ss3/pQrBaiXVucuaBWpHWOJNoYubI94JKcVRhrS5B9UaXZs74h.qu', 'fofiok', 5, 'USR:kulcs', 1, '2026-11-30 18:54:49', 1, 1, 1, 1, 1, 1, 1),
(4, 2, 'Nagy Péter', 'peter', '$2b$10$IQXxhxrhj1pgmZ1FI9Fg2eJYZQabISHQnZ.NCiUI7l5.ZEj304mom', 'raktaros', 1, 'USR:peter', 1, '2026-11-30 18:54:43', 0, 0, 1, 0, 0, 0, 0);

-- --------------------------------------------------------

--
-- Tábla szerkezet ehhez a táblához `keszlet`
--

CREATE TABLE `keszlet` (
  `id` int(10) UNSIGNED NOT NULL,
  `cikk_id` int(10) UNSIGNED NOT NULL,
  `tarhely_id` int(10) UNSIGNED NOT NULL,
  `mennyiseg` int(11) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_hungarian_ci;

-- --------------------------------------------------------

--
-- Tábla szerkezet ehhez a táblához `mozgas`
--

CREATE TABLE `mozgas` (
  `id` int(10) UNSIGNED NOT NULL,
  `ceg_id` int(10) UNSIGNED NOT NULL,
  `felhasznalo_id` int(10) UNSIGNED DEFAULT NULL,
  `ido` datetime NOT NULL,
  `tipus` enum('bevetel','kiszedes','leltar','uj_cikk','atpakolas') NOT NULL,
  `cikk_id` int(10) UNSIGNED DEFAULT NULL,
  `tarhely_id` int(10) UNSIGNED DEFAULT NULL,
  `cel_tarhely_id` int(10) UNSIGNED DEFAULT NULL,
  `mennyiseg` int(11) NOT NULL,
  `nyilvantartott` int(11) DEFAULT NULL,
  `szamolt` int(11) DEFAULT NULL,
  `idotartam_mp` int(10) UNSIGNED DEFAULT NULL,
  `reszlet` varchar(200) NOT NULL,
  `eszkoz` varchar(40) DEFAULT NULL,
  `szinkron` enum('helyben','varakozik','szinkronizalva') NOT NULL DEFAULT 'helyben',
  `visszaallitva` tinyint(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_hungarian_ci;

-- --------------------------------------------------------

--
-- Tábla szerkezet ehhez a táblához `rendeles`
--

CREATE TABLE `rendeles` (
  `id` int(10) UNSIGNED NOT NULL,
  `ceg_id` int(10) UNSIGNED NOT NULL,
  `azonosito` varchar(40) NOT NULL,
  `forras` enum('webshop','bolt') NOT NULL,
  `prioritas` int(11) NOT NULL DEFAULT 0,
  `allapot` enum('foglalva','kiszedes','lezarva') NOT NULL DEFAULT 'foglalva',
  `letrehozva` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_hungarian_ci;

-- --------------------------------------------------------

--
-- Tábla szerkezet ehhez a táblához `rendeles_tetel`
--

CREATE TABLE `rendeles_tetel` (
  `id` int(10) UNSIGNED NOT NULL,
  `rendeles_id` int(10) UNSIGNED NOT NULL,
  `cikk_id` int(10) UNSIGNED NOT NULL,
  `tarhely_id` int(10) UNSIGNED NOT NULL,
  `mennyiseg` int(10) UNSIGNED NOT NULL,
  `sorrend` int(10) UNSIGNED NOT NULL,
  `allapot` enum('beolvasva','kovetkezo','utana') NOT NULL DEFAULT 'utana'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_hungarian_ci;

-- --------------------------------------------------------

--
-- Tábla szerkezet ehhez a táblához `tarhely`
--

CREATE TABLE `tarhely` (
  `id` int(10) UNSIGNED NOT NULL,
  `ceg_id` int(10) UNSIGNED NOT NULL,
  `sor` char(1) DEFAULT NULL,
  `oszlop` tinyint(3) UNSIGNED DEFAULT NULL,
  `szint` tinyint(3) UNSIGNED DEFAULT NULL,
  `kod` varchar(20) NOT NULL,
  `ideiglenes` tinyint(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_hungarian_ci;

--
-- A tábla adatainak kiíratása `tarhely`
--

INSERT INTO `tarhely` (`id`, `ceg_id`, `sor`, `oszlop`, `szint`, `kod`, `ideiglenes`) VALUES
(4, 2, NULL, NULL, NULL, 'IDEG', 1);

--
-- Indexek a kiírt táblákhoz
--

--
-- A tábla indexei `ceg`
--
ALTER TABLE `ceg`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_ceg_azonosito` (`azonosito`);

--
-- A tábla indexei `cikk`
--
ALTER TABLE `cikk`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_cikk_cikkszam` (`ceg_id`,`cikkszam`),
  ADD UNIQUE KEY `uq_cikk_vonalkod` (`ceg_id`,`vonalkod`),
  ADD UNIQUE KEY `uq_cikk_kod` (`ceg_id`,`kod`);

--
-- A tábla indexei `felhasznalo`
--
ALTER TABLE `felhasznalo`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_felhasznalo_nev` (`ceg_id`,`felhasznalonev`),
  ADD UNIQUE KEY `uq_felhasznalo_kod` (`ceg_id`,`kod`);

--
-- A tábla indexei `keszlet`
--
ALTER TABLE `keszlet`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_keszlet_hely` (`cikk_id`,`tarhely_id`),
  ADD KEY `fk_keszlet_tarhely` (`tarhely_id`);

--
-- A tábla indexei `mozgas`
--
ALTER TABLE `mozgas`
  ADD PRIMARY KEY (`id`),
  ADD KEY `ix_mozgas_ido` (`ceg_id`,`ido`),
  ADD KEY `ix_mozgas_szinkron` (`ceg_id`,`szinkron`),
  ADD KEY `fk_mozgas_felhasznalo` (`felhasznalo_id`),
  ADD KEY `fk_mozgas_cikk` (`cikk_id`),
  ADD KEY `fk_mozgas_tarhely` (`tarhely_id`),
  ADD KEY `fk_mozgas_cel` (`cel_tarhely_id`);

--
-- A tábla indexei `rendeles`
--
ALTER TABLE `rendeles`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_rendeles_azonosito` (`ceg_id`,`azonosito`);

--
-- A tábla indexei `rendeles_tetel`
--
ALTER TABLE `rendeles_tetel`
  ADD PRIMARY KEY (`id`),
  ADD KEY `ix_rendeles_tetel_sorrend` (`rendeles_id`,`sorrend`),
  ADD KEY `fk_tetel_cikk` (`cikk_id`),
  ADD KEY `fk_tetel_tarhely` (`tarhely_id`);

--
-- A tábla indexei `tarhely`
--
ALTER TABLE `tarhely`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_tarhely_kod` (`ceg_id`,`kod`);

--
-- A kiírt táblák AUTO_INCREMENT értéke
--

--
-- AUTO_INCREMENT a táblához `ceg`
--
ALTER TABLE `ceg`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT a táblához `cikk`
--
ALTER TABLE `cikk`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT a táblához `felhasznalo`
--
ALTER TABLE `felhasznalo`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT a táblához `keszlet`
--
ALTER TABLE `keszlet`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;

--
-- AUTO_INCREMENT a táblához `mozgas`
--
ALTER TABLE `mozgas`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=8;

--
-- AUTO_INCREMENT a táblához `rendeles`
--
ALTER TABLE `rendeles`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT a táblához `rendeles_tetel`
--
ALTER TABLE `rendeles_tetel`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT a táblához `tarhely`
--
ALTER TABLE `tarhely`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=5;

--
-- Megkötések a kiírt táblákhoz
--

--
-- Megkötések a táblához `cikk`
--
ALTER TABLE `cikk`
  ADD CONSTRAINT `fk_cikk_ceg` FOREIGN KEY (`ceg_id`) REFERENCES `ceg` (`id`);

--
-- Megkötések a táblához `felhasznalo`
--
ALTER TABLE `felhasznalo`
  ADD CONSTRAINT `fk_felhasznalo_ceg` FOREIGN KEY (`ceg_id`) REFERENCES `ceg` (`id`);

--
-- Megkötések a táblához `keszlet`
--
ALTER TABLE `keszlet`
  ADD CONSTRAINT `fk_keszlet_cikk` FOREIGN KEY (`cikk_id`) REFERENCES `cikk` (`id`),
  ADD CONSTRAINT `fk_keszlet_tarhely` FOREIGN KEY (`tarhely_id`) REFERENCES `tarhely` (`id`);

--
-- Megkötések a táblához `mozgas`
--
ALTER TABLE `mozgas`
  ADD CONSTRAINT `fk_mozgas_ceg` FOREIGN KEY (`ceg_id`) REFERENCES `ceg` (`id`),
  ADD CONSTRAINT `fk_mozgas_cel` FOREIGN KEY (`cel_tarhely_id`) REFERENCES `tarhely` (`id`),
  ADD CONSTRAINT `fk_mozgas_cikk` FOREIGN KEY (`cikk_id`) REFERENCES `cikk` (`id`),
  ADD CONSTRAINT `fk_mozgas_felhasznalo` FOREIGN KEY (`felhasznalo_id`) REFERENCES `felhasznalo` (`id`),
  ADD CONSTRAINT `fk_mozgas_tarhely` FOREIGN KEY (`tarhely_id`) REFERENCES `tarhely` (`id`);

--
-- Megkötések a táblához `rendeles`
--
ALTER TABLE `rendeles`
  ADD CONSTRAINT `fk_rendeles_ceg` FOREIGN KEY (`ceg_id`) REFERENCES `ceg` (`id`);

--
-- Megkötések a táblához `rendeles_tetel`
--
ALTER TABLE `rendeles_tetel`
  ADD CONSTRAINT `fk_tetel_cikk` FOREIGN KEY (`cikk_id`) REFERENCES `cikk` (`id`),
  ADD CONSTRAINT `fk_tetel_rendeles` FOREIGN KEY (`rendeles_id`) REFERENCES `rendeles` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_tetel_tarhely` FOREIGN KEY (`tarhely_id`) REFERENCES `tarhely` (`id`);

--
-- Megkötések a táblához `tarhely`
--
ALTER TABLE `tarhely`
  ADD CONSTRAINT `fk_tarhely_ceg` FOREIGN KEY (`ceg_id`) REFERENCES `ceg` (`id`);
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
