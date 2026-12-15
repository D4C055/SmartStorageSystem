using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media.Imaging;

namespace RaktarKliensWPF
{
    public partial class MainWindow : Window
    {
        private CookieContainer cookieContainer = new CookieContainer();
        private const string BaseUrl = "http://localhost:3000";
        private string offlineQueueFile = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "offline_queue.json");
        private StringBuilder _scannerBuffer = new StringBuilder();
        private System.Windows.Threading.DispatcherTimer _scannerTimer;

        public MainWindow()
        {
            InitializeComponent();
            InitScanner();
            var timer = new System.Windows.Threading.DispatcherTimer();
            timer.Interval = TimeSpan.FromSeconds(2);
            timer.Tick += (s, e) => Szinkronizal();
            timer.Start();
        }

        private void InitScanner()
        {
            _scannerTimer = new System.Windows.Threading.DispatcherTimer();
            _scannerTimer.Interval = TimeSpan.FromMilliseconds(80);
            _scannerTimer.Tick += (s, e) =>
            {
                _scannerTimer.Stop();
                _scannerBuffer.Clear();
            };
        }

        private void TextBox_KeyDown(object sender, KeyEventArgs e)
        {
            var textBox = (TextBox)sender;

            if (e.Key == Key.Enter)
            {
                _scannerTimer?.Stop();
                string kod = _scannerBuffer.ToString().Trim();
                _scannerBuffer.Clear();

                if (kod.Length > 0)
                {
                    textBox.Text = kod;
                    textBox.CaretIndex = textBox.Text.Length;
                }
                e.Handled = true;
            }
            else
            {
                _scannerBuffer.Append(e.Key.ToString());
                _scannerTimer?.Stop();
                _scannerTimer?.Start();
            }
        }

        private void OfflineMent(string url, string method, string body)
        {
            try
            {
                var queue = OfflineOlvas();
                queue.Add(new OfflineItem { Url = url, Method = method, Body = body, Ido = DateTime.Now.ToString("o") });
                File.WriteAllText(offlineQueueFile, JsonSerializer.Serialize(queue));
            }
            catch (Exception ex)
            {
                MessageBox.Show("Hiba az offline mentés közben: " + ex.Message);
            }
        }

        private List<OfflineItem> OfflineOlvas()
        {
            try
            {
                if (File.Exists(offlineQueueFile))
                {
                    string existing = File.ReadAllText(offlineQueueFile);
                    return JsonSerializer.Deserialize<List<OfflineItem>>(existing) ?? new List<OfflineItem>();
                }
            }
            catch { }
            return new List<OfflineItem>();
        }

        private void OfflineTorles()
        {
            try
            {
                if (File.Exists(offlineQueueFile))
                {
                    File.Delete(offlineQueueFile);
                }
            }
            catch { }
        }

        private void Szinkronizal()
        {
            try
            {
                var queue = OfflineOlvas();
                if (queue.Count == 0) return;

                var request = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/status");
                request.Method = "GET";
                request.Timeout = 1000;
                request.CookieContainer = cookieContainer;

                using (var response = (HttpWebResponse)request.GetResponse())
                {
                }

                int sikeres = 0;
                foreach (var item in queue)
                {
                    try
                    {
                        var req = (HttpWebRequest)WebRequest.Create(BaseUrl + item.Url);
                        req.Method = item.Method;
                        req.ContentType = "application/json";
                        req.CookieContainer = cookieContainer;

                        byte[] body = Encoding.UTF8.GetBytes(item.Body);
                        req.ContentLength = body.Length;

                        using (var stream = req.GetRequestStream())
                        {
                            stream.Write(body, 0, body.Length);
                        }

                        using (var res = (HttpWebResponse)req.GetResponse())
                        {
                            sikeres++;
                        }
                    }
                    catch
                    {
                        break;
                    }
                }

                if (sikeres > 0)
                {
                    OfflineTorles();
                    MessageBox.Show(sikeres + " offline művelet szinkronizálva!");
                }
            }
            catch
            {
            }
        }

        private class OfflineItem
        {
            public string Url { get; set; }
            public string Method { get; set; }
            public string Body { get; set; }
            public string Ido { get; set; }
        }

        private void BtnCheckStatus_Click(object sender, RoutedEventArgs e)
        {
            StatusText.Text = "Kapcsolódás...";
            StatusText.Foreground = System.Windows.Media.Brushes.Orange;

            try
            {
                var request = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/status");
                request.Method = "GET";
                request.CookieContainer = cookieContainer;
                using (var response = (HttpWebResponse)request.GetResponse())
                using (var reader = new StreamReader(response.GetResponseStream()))
                {
                    string responseBody = reader.ReadToEnd();
                    StatusText.Text = "Szerver fut: " + responseBody;
                    StatusText.Foreground = System.Windows.Media.Brushes.Green;
                }
            }
            catch (Exception ex)
            {
                StatusText.Text = "Hiba: " + ex.Message;
                StatusText.Foreground = System.Windows.Media.Brushes.Red;
            }
        }

        private void BtnLogin_Click(object sender, RoutedEventArgs e)
        {
            LoginStatusText.Text = "Cég beléptetése...";
            LoginStatusText.Foreground = System.Windows.Media.Brushes.Orange;

            try
            {
                cookieContainer = new CookieContainer();

                var loginData = new
                {
                    azonosito = TxtCegAzonosito.Text.Trim(),
                    jelszo = TxtJelszo.Password
                };

                string json = JsonSerializer.Serialize(loginData);
                byte[] data = Encoding.UTF8.GetBytes(json);

                var request = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/ceg/belepes");
                request.Method = "POST";
                request.ContentType = "application/json";
                request.ContentLength = data.Length;
                request.CookieContainer = cookieContainer;

                using (var stream = request.GetRequestStream())
                {
                    stream.Write(data, 0, data.Length);
                }

                using (var response = (HttpWebResponse)request.GetResponse())
                {
                }

                var profilRequest = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/profilok");
                profilRequest.Method = "GET";
                profilRequest.CookieContainer = cookieContainer;

                using (var profilResponse = (HttpWebResponse)profilRequest.GetResponse())
                using (var reader = new StreamReader(profilResponse.GetResponseStream()))
                {
                    string responseBody = reader.ReadToEnd();
                    using (JsonDocument doc = JsonDocument.Parse(responseBody))
                    {
                        CmbFelhasznalo.Items.Clear();
                        foreach (var item in doc.RootElement.GetProperty("data").EnumerateArray())
                        {
                            string nev = item.GetProperty("nev").GetString();
                            int id = item.GetProperty("id").GetInt32();
                            CmbFelhasznalo.Items.Add(new ComboBoxItem { Content = nev + " (ID: " + id + ")", Tag = id });
                        }
                    }
                }

                LoginStatusText.Text = "Cég beléptetve! Válassz felhasználót.";
                LoginStatusText.Foreground = System.Windows.Media.Brushes.Green;
            }
            catch (WebException ex)
            {
                if (ex.Response != null)
                {
                    using (var reader = new StreamReader(ex.Response.GetResponseStream()))
                    {
                        string error = reader.ReadToEnd();
                        LoginStatusText.Text = "Hiba: " + error;
                        LoginStatusText.Foreground = System.Windows.Media.Brushes.Red;
                    }
                }
                else
                {
                    LoginStatusText.Text = "Hiba: " + ex.Message;
                    LoginStatusText.Foreground = System.Windows.Media.Brushes.Red;
                }
            }
        }

        private void BtnUserLogin_Click(object sender, RoutedEventArgs e)
        {
            if (CmbFelhasznalo.SelectedItem == null)
            {
                LoginStatusText.Text = "Válassz felhasználót!";
                LoginStatusText.Foreground = System.Windows.Media.Brushes.Red;
                return;
            }

            LoginStatusText.Text = "Felhasználó beléptetése...";
            LoginStatusText.Foreground = System.Windows.Media.Brushes.Orange;

            try
            {
                var selected = (ComboBoxItem)CmbFelhasznalo.SelectedItem;
                int userId = (int)selected.Tag;

                var userLoginData = new
                {
                    felhasznalo_id = userId,
                    jelszo = TxtJelszo.Password
                };

                string userJson = JsonSerializer.Serialize(userLoginData);
                byte[] userData = Encoding.UTF8.GetBytes(userJson);

                var userRequest = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/belepes");
                userRequest.Method = "POST";
                userRequest.ContentType = "application/json";
                userRequest.ContentLength = userData.Length;
                userRequest.CookieContainer = cookieContainer;

                using (var stream = userRequest.GetRequestStream())
                {
                    stream.Write(userData, 0, userData.Length);
                }

                using (var userResponse = (HttpWebResponse)userRequest.GetResponse())
                {
                    LoginStatusText.Text = "Sikeres bejelentkezés: " + selected.Content;
                    LoginStatusText.Foreground = System.Windows.Media.Brushes.Green;
                }
            }
            catch (WebException ex)
            {
                if (ex.Response != null)
                {
                    using (var reader = new StreamReader(ex.Response.GetResponseStream()))
                    {
                        string error = reader.ReadToEnd();
                        LoginStatusText.Text = "Hiba: " + error;
                        LoginStatusText.Foreground = System.Windows.Media.Brushes.Red;
                    }
                }
                else
                {
                    LoginStatusText.Text = "Hiba: " + ex.Message;
                    LoginStatusText.Foreground = System.Windows.Media.Brushes.Red;
                }
            }
        }

        private void BtnGenerateQr_Click(object sender, RoutedEventArgs e)
        {
            string kod = TxtQrKod.Text.Trim();
            if (string.IsNullOrEmpty(kod))
            {
                MessageBox.Show("Add meg a kódot!");
                return;
            }

            try
            {
                string url = BaseUrl + "/api/qr?kod=" + Uri.EscapeDataString(kod);
                var request = (HttpWebRequest)WebRequest.Create(url);
                request.Method = "GET";
                request.CookieContainer = cookieContainer;

                using (var response = (HttpWebResponse)request.GetResponse())
                using (var stream = response.GetResponseStream())
                {
                    byte[] imageBytes;
                    using (var ms = new MemoryStream())
                    {
                        stream.CopyTo(ms);
                        imageBytes = ms.ToArray();
                    }

                    using (var ms = new MemoryStream(imageBytes))
                    {
                        BitmapImage bitmap = new BitmapImage();
                        bitmap.BeginInit();
                        bitmap.StreamSource = ms;
                        bitmap.CacheOption = BitmapCacheOption.OnLoad;
                        bitmap.DecodePixelWidth = 240;
                        bitmap.DecodePixelHeight = 240;
                        bitmap.EndInit();
                        ImgQrKod.Source = bitmap;
                    }
                }
            }
            catch (WebException ex)
            {
                if (ex.Response != null)
                {
                    using (var reader = new StreamReader(ex.Response.GetResponseStream()))
                    {
                        string error = reader.ReadToEnd();
                        MessageBox.Show("Hiba: " + error);
                    }
                }
                else
                {
                    MessageBox.Show("Hiba: " + ex.Message);
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show("Hiba: " + ex.Message);
            }
        }

        private void BtnBevetel_Click(object sender, RoutedEventArgs e)
        {
            BevetelStatusText.Text = "Betárolás...";
            BevetelStatusText.Foreground = System.Windows.Media.Brushes.Orange;

            var data = new
            {
                cikk = TxtBevetelCikk.Text.Trim(),
                polc = TxtBevetelPolc.Text.Trim(),
                mennyiseg = int.Parse(TxtBevetelMennyiseg.Text.Trim())
            };

            string json = JsonSerializer.Serialize(data);

            try
            {
                var request = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/bevetel");
                request.Method = "POST";
                request.ContentType = "application/json";
                request.CookieContainer = cookieContainer;

                byte[] body = Encoding.UTF8.GetBytes(json);
                request.ContentLength = body.Length;

                using (var stream = request.GetRequestStream())
                {
                    stream.Write(body, 0, body.Length);
                }

                using (var response = (HttpWebResponse)request.GetResponse())
                using (var reader = new StreamReader(response.GetResponseStream()))
                {
                    string responseBody = reader.ReadToEnd();
                    BevetelStatusText.Text = "Sikeres betárolás!";
                    BevetelStatusText.Foreground = System.Windows.Media.Brushes.Green;
                }
            }
            catch (WebException)
            {
                OfflineMent("/api/bevetel", "POST", json);
                BevetelStatusText.Text = "Offline mód: a művelet elmentve. Később szinkronizálódik.";
                BevetelStatusText.Foreground = System.Windows.Media.Brushes.Orange;
            }
            catch (Exception ex)
            {
                BevetelStatusText.Text = "Hiba: " + ex.Message;
                BevetelStatusText.Foreground = System.Windows.Media.Brushes.Red;
            }
        }

        private void BtnKiszedesBeolvas_Click(object sender, RoutedEventArgs e)
        {
            KiszedesStatusText.Text = "Beolvasás...";
            KiszedesStatusText.Foreground = System.Windows.Media.Brushes.Orange;

            var data = new
            {
                rendeles_id = int.Parse(TxtKiszedesRendeles.Text.Trim()),
                kod = TxtKiszedesKod.Text.Trim()
            };

            string json = JsonSerializer.Serialize(data);

            try
            {
                var request = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/kiszedes/beolvas");
                request.Method = "POST";
                request.ContentType = "application/json";
                request.CookieContainer = cookieContainer;

                byte[] body = Encoding.UTF8.GetBytes(json);
                request.ContentLength = body.Length;

                using (var stream = request.GetRequestStream())
                {
                    stream.Write(body, 0, body.Length);
                }

                using (var response = (HttpWebResponse)request.GetResponse())
                using (var reader = new StreamReader(response.GetResponseStream()))
                {
                    string responseBody = reader.ReadToEnd();
                    KiszedesStatusText.Text = "Beolvasva!";
                    KiszedesStatusText.Foreground = System.Windows.Media.Brushes.Green;
                }
            }
            catch (WebException)
            {
                OfflineMent("/api/kiszedes/beolvas", "POST", json);
                KiszedesStatusText.Text = "Offline mód: a művelet elmentve. Később szinkronizálódik.";
                KiszedesStatusText.Foreground = System.Windows.Media.Brushes.Orange;
            }
            catch (Exception ex)
            {
                KiszedesStatusText.Text = "Hiba: " + ex.Message;
                KiszedesStatusText.Foreground = System.Windows.Media.Brushes.Red;
            }
        }

        private void BtnKiszedesLezar_Click(object sender, RoutedEventArgs e)
        {
            KiszedesStatusText.Text = "Lezárás...";
            KiszedesStatusText.Foreground = System.Windows.Media.Brushes.Orange;

            var data = new
            {
                rendeles_id = int.Parse(TxtKiszedesRendeles.Text.Trim())
            };

            string json = JsonSerializer.Serialize(data);

            try
            {
                var request = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/kiszedes/lezar");
                request.Method = "POST";
                request.ContentType = "application/json";
                request.CookieContainer = cookieContainer;

                byte[] body = Encoding.UTF8.GetBytes(json);
                request.ContentLength = body.Length;

                using (var stream = request.GetRequestStream())
                {
                    stream.Write(body, 0, body.Length);
                }

                using (var response = (HttpWebResponse)request.GetResponse())
                using (var reader = new StreamReader(response.GetResponseStream()))
                {
                    string responseBody = reader.ReadToEnd();
                    KiszedesStatusText.Text = "Kiszedés lezárva!";
                    KiszedesStatusText.Foreground = System.Windows.Media.Brushes.Green;
                }
            }
            catch (WebException)
            {
                OfflineMent("/api/kiszedes/lezar", "POST", json);
                KiszedesStatusText.Text = "Offline mód: a művelet elmentve. Később szinkronizálódik.";
                KiszedesStatusText.Foreground = System.Windows.Media.Brushes.Orange;
            }
            catch (Exception ex)
            {
                KiszedesStatusText.Text = "Hiba: " + ex.Message;
                KiszedesStatusText.Foreground = System.Windows.Media.Brushes.Red;
            }
        }

        private void BtnLeltar_Click(object sender, RoutedEventArgs e)
        {
            LeltarStatusText.Text = "Igazítás...";
            LeltarStatusText.Foreground = System.Windows.Media.Brushes.Orange;

            var data = new
            {
                cikk_id = int.Parse(TxtLeltarCikkId.Text.Trim()),
                tarhely_id = int.Parse(TxtLeltarTarhelyId.Text.Trim()),
                szamolt = int.Parse(TxtLeltarSzamolt.Text.Trim())
            };

            string json = JsonSerializer.Serialize(data);

            try
            {
                var request = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/leltar");
                request.Method = "POST";
                request.ContentType = "application/json";
                request.CookieContainer = cookieContainer;

                byte[] body = Encoding.UTF8.GetBytes(json);
                request.ContentLength = body.Length;

                using (var stream = request.GetRequestStream())
                {
                    stream.Write(body, 0, body.Length);
                }

                using (var response = (HttpWebResponse)request.GetResponse())
                using (var reader = new StreamReader(response.GetResponseStream()))
                {
                    string responseBody = reader.ReadToEnd();
                    LeltarStatusText.Text = "Leltár igazítva!";
                    LeltarStatusText.Foreground = System.Windows.Media.Brushes.Green;
                }
            }
            catch (WebException)
            {
                OfflineMent("/api/leltar", "POST", json);
                LeltarStatusText.Text = "Offline mód: a művelet elmentve. Később szinkronizálódik.";
                LeltarStatusText.Foreground = System.Windows.Media.Brushes.Orange;
            }
            catch (Exception ex)
            {
                LeltarStatusText.Text = "Hiba: " + ex.Message;
                LeltarStatusText.Foreground = System.Windows.Media.Brushes.Red;
            }
        }
    }
}