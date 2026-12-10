---
title: "Arch配置问题汇总"
description: "由于时间有点久远,这些零散的记录让deepseek帮忙整理了一下,不过这些问题真的有必要记录一下QAQ"
pubDate: "2026-12-10"
tags: ["系统折腾","archlinux"]
series: "linux折腾"
---
## 引言
作为一名开发者，我决定将 Arch Linux 作为长期使用的主力系统。设备搭载了 **Intel Core Ultra 5**（较新的架构），引导使用 `systemd-boot`，文件系统为 `Btrfs`，桌面环境选择了基于 `niri` 的极简 Wayland 桌面 **Dux**。

---

## 第一章：安装与引导的“开门黑”

### 坑 1：`bootctl install` 成功，但显示 `0 entries`
*   **现象**：在 `arch-chroot` 环境安装完 systemd-boot 后，提示找不到任何启动项，且伴随红字安全警告。
*   **原因**：chroot 环境下无法直接向主板 NVRAM 写入引导变量；未创建内核入口文件；红字警告只是 `/boot` 目录权限太宽，导致随机种子文件可读。
*   **解决方案**：
    1. 安装 `efibootmgr`，手动写入 UEFI 启动项：
       `efibootmgr --create --disk /dev/nvme0n1 --part 1 --loader '\EFI\systemd\systemd-bootx64.efi' --label "Linux Boot Manager" --unicode`
    2. 手动创建 `/boot/loader/entries/arch.conf`。**注意：Intel 用户必须在 `initramfs` 之前加载微码 `intel-ucode.img`。**

### 坑 2：重启掉进 `grub>` 幽灵命令行
*   **现象**：格式化旧系统后重启，主板依然优先加载了残存的 GRUB。
*   **解决方案**：进 BIOS 修改启动顺序，或在系统内执行 `efibootmgr -o 0003,0002` 调整优先级，并用 `efibootmgr -b 0001 -B` 删掉旧系统的残留启动项。

### 坑 3：致命的手滑 —— `Emergency Mode` (紧急模式)
*   **现象**：系统启动超时，无法挂载根分区。
*   **原因**：在写 `arch.conf` 时，肉眼核对 UUID，把 `0283` 敲成了 `8283`。
*   **解决方案**：Live USB 启动，`arch-chroot` 进去，用 `blkid` 核对并修正。
*   **经验教训**：**永远不要肉眼核对 UUID，一定要用 `blkid` 复制粘贴！**

---

## 第二章：Wayland 桌面与启动死锁

### 坑 4：`niri-session` 死磕 D-Bus
*   **现象**：TTY 下启动报错 `Failed to connect to user scope bus`。
*   **解决方案**：纯 TTY 下 systemd 用户实例未完全拉起。放弃使用包装脚本，改用 `dbus-run-session niri --session` 直接启动。

### 坑 5：最恐怖的无尽死锁 —— `Too many open files`
*   **现象**：为了实现开机自动进桌面，在 `~/.bash_profile` 写了自动启动代码（且把 `exec` 敲成了 `ecec`，`]` 前漏了空格）。导致桌面启动失败 → TTY 自动重新拉起 → 无限循环死锁，几毫秒内耗尽系统文件句柄，屏幕疯狂刷红字，键盘失效。
*   **救砖方案**：
    1. 长按电源强制关机。
    2. 在 systemd-boot 菜单按 `e` 编辑启动参数，在最后加上 `systemd.unit=multi-user.target`，绕过图形界面直接进纯文本。
    3. 删掉自动登录配置：`rm /etc/systemd/system/getty@tty1.service.d/autologin.conf`。
    4. 修复 `~/.bash_profile` 的语法错误。
*   **经验教训**：Bash 脚本里的**空格极其重要**；自动登录配合自动启动桌面，一旦脚本报错，极易引发无限重试的死循环。

### 坑 6：进入桌面后的“灰屏卡死”
*   **现象**：启动后屏幕灰屏，只有鼠标能动，`Super + T` 无反应。
*   **原因**：Dux 旧配置残留与显卡冲突；且系统根本没装默认终端（`alacritty`）。
*   **解决方案**：清理旧的 `~/.config/niri` 和 `~/.config/dms`，安装 `alacritty`。纯净启动确认底层没问题后，再重新配置 Dux。

### ✅ 最终完美的自动启动方案
**`~/.bash_profile`**（注意是 `niri --session` 而非 `niri-session`）：
```bash
if [ -z "$WAYLAND_DISPLAY" ] && [ "$(tty)" = "/dev/tty1" ]; then
    exec dbus-run-session niri --session
fi
```
**`~/.config/niri/config.kdl`**（分离启动，避免冲突）：
```kdl
spawn-at-startup "dms" "run"
spawn-at-startup "fcitx5" "-d"
```

---

## 第三章：搭建 Btrfs 安全网 (Snapper)

有了 `snap-pac`，每次 `pacman` 更新前都会自动打快照，再也不用担心滚挂。

### 坑 7：Snapper 接管已存在的 `@snapshots` 子卷
*   **现象**：如果你提前分好了 `@` 和 `@snapshots`，直接运行 `snapper -c root create-config /` 会因为 Snapper 试图自动创建 `.snapshots` 子卷而报错。
*   **解决方案**：采用“卸载 -> 生成配置 -> 删除默认子卷 -> 挂载回自定义子卷”的四步走战略。
    1. `sudo umount /.snapshots && sudo rmdir /.snapshots`
    2. `sudo snapper -c root create-config /`
    3. `sudo umount /.snapshots && sudo btrfs subvolume delete /.snapshots && sudo rmdir /.snapshots`
    4. `sudo mkdir /.snapshots && sudo mount -o subvol=@snapshots /dev/nvme0n1p6 /.snapshots`
*   **效果**：配合 `snap-pac` 自动生成 `pre` 和 `post` 快照，并成功创建了“Golden Baseline”快照。

---

## 第四章：极其折磨的“无声”之旅（Intel Ultra 5 声卡排雷）

这是本次折腾耗时最长的一环。新架构硬件在 Linux 下的音频支持经常会有延迟。

### 坑 8：Firefox 没有声音，`pavucontrol` 里只有 `Dummy Output`
*   **第一层原因**：Firefox 走 PulseAudio 接口，但 `pipewire-pulse` 服务被屏蔽了。
    *   **解决**：`systemctl --user unmask pipewire-pulse.service && systemctl --user enable --now pipewire-pulse.service`。
*   **第二层原因**：还是无声。运行 `aplay -l` 提示 `no soundcards found`。这意味着不是软件路由问题，而是**内核根本没识别到声卡硬件**。

### 坑 9：SOF 固件缺失导致声卡“失踪”
*   **排查过程**：运行 `sudo dmesg | grep -E 'sof|snd'`，发现关键报错：`sof_probe_work failed err: -2`，并提示找不到 `intel/sof-ipc4/arl/sof-arl.ri` 文件。
*   **原因**：**Intel Core Ultra** 架构依赖 Sound Open Firmware (SOF)。如果 `sof-firmware` 包版本不够新，或者缺少特定的 Topology 文件，内核驱动就会直接罢工。
*   **最终解决方案**：
    1. 安装最新的固件与配置包：`sudo pacman -S sof-firmware alsa-ucm-conf`。
    2. 重启电脑，让内核重新加载固件。
    3. 再次运行 `aplay -l`，成功输出 `sof-hda-dsp`。此时 PipeWire 瞬间识别到了硬件，声音终于出来了！

---
