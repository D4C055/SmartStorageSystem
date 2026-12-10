using System;
using System.IO;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Windows;
using System.Windows.Media.Imaging;

namespace RaktarKliensWPF
{
    public partial class MainWindow : Window
    {
        private string sessionCookie = "";
        private const string BaseUrl = "http://localhost:3000";

        public MainWindow()
        {
            InitializeComponent();
        }

        private void BtnCheckStatus_Click(object sender, RoutedEventArgs e)
        {
            StatusText.Text = "Kapcsolódás...";
            StatusText.Foreground = System.Windows.Media.Brushes.Orange;

            try
            {
                var request = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/status");
                request.Method = "GET";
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
            LoginStatusText.Text = "Bejelentkezés...";
            LoginStatusText.Foreground = System.Windows.Media.Brushes.Orange;

            try
            {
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

                using (var stream = request.GetRequestStream())
                {
                    stream.Write(data, 0, data.Length);
                }

                using (var response = (HttpWebResponse)request.GetResponse())
                {
                    string setCookie = response.Headers["Set-Cookie"];
                    if (!string.IsNullOrEmpty(setCookie))
                    {
                        string[] parts = setCookie.Split(';');
                        sessionCookie = parts[0];
                    }
                }

                var userLoginData = new
                {
                    felhasznalo_id = 3,
                    jelszo = TxtJelszo.Password
                };

                string userJson = JsonSerializer.Serialize(userLoginData);
                byte[] userData = Encoding.UTF8.GetBytes(userJson);

                var userRequest = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/belepes");
                userRequest.Method = "POST";
                userRequest.ContentType = "application/json";
                userRequest.ContentLength = userData.Length;
                userRequest.Headers.Add("Cookie", sessionCookie);

                using (var stream = userRequest.GetRequestStream())
                {
                    stream.Write(userData, 0, userData.Length);
                }

                using (var userResponse = (HttpWebResponse)userRequest.GetResponse())
                {
                    LoginStatusText.Text = "Sikeres bejelentkezés (főfiók)!";
                    LoginStatusText.Foreground = System.Windows.Media.Brushes.Green;
                }
            }
            catch (WebException ex)
            {
                using (var reader = new StreamReader(ex.Response.GetResponseStream()))
                {
                    string error = reader.ReadToEnd();
                    LoginStatusText.Text = "Hiba: " + error;
                    LoginStatusText.Foreground = System.Windows.Media.Brushes.Red;
                }
            }
            catch (Exception ex)
            {
                LoginStatusText.Text = "Hiba: " + ex.Message;
                LoginStatusText.Foreground = System.Windows.Media.Brushes.Red;
            }
        }

        private void BtnGenerateQr_Click(object sender, RoutedEventArgs e)
        {
            string kod = TxtQrKod.Text.Trim();
            if (string.IsNullOrEmpty(kod))
            {
                MessageBox.Show("Kérlek, add meg a kódot!");
                return;
            }

            if (string.IsNullOrEmpty(sessionCookie))
            {
                MessageBox.Show("Kérlek, előbb jelentkezz be a 'Bejelentkezés' fülön!");
                return;
            }

            try
            {
                string url = BaseUrl + "/api/qr?kod=" + Uri.EscapeDataString(kod);
                var request = (HttpWebRequest)WebRequest.Create(url);
                request.Method = "GET";
                request.Headers.Add("Cookie", sessionCookie);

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
                using (var reader = new StreamReader(ex.Response.GetResponseStream()))
                {
                    string error = reader.ReadToEnd();
                    MessageBox.Show("Hiba a QR-kód generálása közben: " + error);
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show("Hiba a QR-kód generálása közben: " + ex.Message);
            }
        }
    }
}