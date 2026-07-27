package com.smartfactory.tablet.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.SettingsBrightness
import androidx.compose.material.icons.filled.TabletAndroid
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.smartfactory.tablet.data.MockData
import com.smartfactory.tablet.session.LoginResult
import com.smartfactory.tablet.theme.AccentSoft
import com.smartfactory.tablet.theme.Background
import com.smartfactory.tablet.theme.Border
import com.smartfactory.tablet.theme.LocalThemeController
import com.smartfactory.tablet.theme.Muted
import com.smartfactory.tablet.theme.OnSurface
import com.smartfactory.tablet.theme.Primary
import com.smartfactory.tablet.theme.Success
import com.smartfactory.tablet.theme.SuccessSoft
import com.smartfactory.tablet.theme.Surface
import com.smartfactory.tablet.theme.ThemeMode

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LoginScreen(
    onLogin: (username: String, password: String, onDone: (LoginResult) -> Unit) -> Unit,
    onSuccess: () -> Unit,
    onMessage: (String) -> Unit,
) {
    var username by remember { mutableStateOf("worker1") }
    var password by remember { mutableStateOf(MockData.DEMO_PASSWORD) }
    var busy by remember { mutableStateOf(false) }
    val shape = RoundedCornerShape(20.dp)
    val theme = LocalThemeController.current

    fun tryLogin() {
        if (busy) return
        busy = true
        onLogin(username, password) { r ->
            busy = false
            when (r) {
                is LoginResult.Success -> {
                    onMessage("Xin chào ${r.user.username}")
                    onSuccess()
                }
                LoginResult.InvalidCredentials -> onMessage("Sai username hoặc mật khẩu")
                LoginResult.AdminNotAllowed -> onMessage("Tài khoản quản lý/CEO chỉ dùng trên Web")
                is LoginResult.Error -> onMessage(r.message)
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        IconButton(
            onClick = theme.cycle,
            modifier = Modifier.align(Alignment.TopEnd),
        ) {
            Icon(
                when (theme.mode) {
                    ThemeMode.Light -> Icons.Default.LightMode
                    ThemeMode.Dark -> Icons.Default.DarkMode
                    ThemeMode.System -> Icons.Default.SettingsBrightness
                },
                contentDescription = "Đổi giao diện sáng/tối",
                tint = Primary,
            )
        }
        Column(
            modifier = Modifier
                .fillMaxWidth(0.92f)
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .background(Primary.copy(alpha = 0.1f))
                    .padding(horizontal = 14.dp, vertical = 8.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(
                        Icons.Default.VerifiedUser,
                        contentDescription = null,
                        tint = Primary,
                        modifier = Modifier.size(16.dp),
                    )
                    Text(
                        "SmartFactory Check & Chat",
                        color = Primary,
                        style = MaterialTheme.typography.labelLarge,
                    )
                }
            }

            Box(
                modifier = Modifier
                    .size(56.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(SuccessSoft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    Icons.Default.TabletAndroid,
                    contentDescription = null,
                    tint = Success,
                    modifier = Modifier.size(28.dp),
                )
            }

            Text(
                "Công nhân / Bộ phận check",
                style = MaterialTheme.typography.headlineMedium,
                color = OnSurface,
            )
            Text(
                "Đăng nhập thiết bị · Checklist đầu ca",
                style = MaterialTheme.typography.bodyMedium,
                color = Muted,
            )

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(shape)
                    .background(Surface)
                    .border(2.dp, Border, shape)
                    .padding(24.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Text("Username", style = MaterialTheme.typography.labelLarge, color = OnSurface)
                OutlinedTextField(
                    value = username,
                    onValueChange = { username = it },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    leadingIcon = {
                        Icon(Icons.Default.TabletAndroid, contentDescription = null, tint = Muted)
                    },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                )

                Text("Mật khẩu", style = MaterialTheme.typography.labelLarge, color = OnSurface)
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    leadingIcon = {
                        Icon(Icons.Default.Lock, contentDescription = null, tint = Muted)
                    },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { tryLogin() }),
                )

                Button(
                    onClick = { tryLogin() },
                    enabled = !busy,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 4.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Primary),
                ) {
                    Text(
                        if (busy) "Đang kết nối SQL..." else "Đăng nhập",
                        modifier = Modifier.padding(vertical = 6.dp),
                    )
                }

                Text(
                    "Tài khoản demo tablet",
                    style = MaterialTheme.typography.labelLarge,
                    color = Muted,
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    MockData.tabletAccounts.forEach { account ->
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(AccentSoft)
                                .border(1.dp, Border, RoundedCornerShape(8.dp))
                                .clickable {
                                    username = account.username
                                    password = MockData.DEMO_PASSWORD
                                }
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                        ) {
                            Text(
                                account.username,
                                style = MaterialTheme.typography.labelSmall,
                                color = OnSurface,
                            )
                        }
                    }
                }
                Text(
                    "Mật khẩu demo: ${MockData.DEMO_PASSWORD}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                )
            }
        }
    }
}
