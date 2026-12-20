
---
title: "一次 Arch Linux 更新翻车与 Btrfs 快照救援实录：Snapper rollback 为什么没有生效？"
description: "修复错误操作导致archlinux进入emergency mode"
pubDate: "2026-12-20"
tags: ["系统折腾","archlinux"]
series: "linux急救"
---

## 前言

最近一次 Arch Linux 系统更新，让我的桌面环境出了点问题。

更新涉及 Dux 桌面相关组件，包括 `dux-gop`、`dux-shell` 等软件包。重启之后，Niri 桌面环境无法正常启动。好在系统仍然能够进入 TTY，说明问题暂时还没有严重到无法访问系统。

考虑到之前已经配置了 Btrfs 和 Snapper，我的第一反应是：直接回滚到更新之前的快照。

按理说，这应该是一件很简单的事情。然而，接下来发生的事情远比预想的复杂：

- Snapper 无法自动识别回滚模式；
- 手动指定回滚模式后，命令虽然执行成功，重启却没有恢复系统；
- 尝试修改快照挂载路径，又导致根文件系统无法挂载；
- 最终只能通过 Arch Linux Live USB 进入救援环境，手动重建根子卷。

折腾一番之后，系统总算恢复正常。

这次经历让我重新认识了 Btrfs 子卷布局、Snapper 回滚机制以及 systemd-boot 启动参数之间的关系。本文记录整个故障排查和恢复过程，也总结一些值得注意的经验。

---

## 一、故障环境与系统布局

先介绍一下本次故障涉及的软硬件环境。

| 项目 | 配置 |
| --- | --- |
| 操作系统 | Arch Linux |
| 文件系统 | Btrfs |
| 快照管理 | Snapper |
| 引导加载器 | systemd-boot |
| 桌面环境 | Niri + Dux |
| 根文件系统 | Btrfs 子卷 |
| EFI 分区 | FAT32 |

### 1. Btrfs 子卷布局

在排查问题之前，首先需要明确系统的 Btrfs 子卷结构。

通过检查 `/etc/fstab`，可以确认当时采用的是独立子卷布局：

| 挂载点 | Btrfs 子卷 |
| --- | --- |
| `/` | `@` |
| `/home` | `@home` |
| `/.snapshots` | `@snapshots` |
| `/boot` | 独立 EFI 分区 |

这里有一个非常重要的细节：

**`@snapshots` 是 Btrfs 顶层下的独立子卷，而不是 `@` 内部的子目录。**

因此，实际的快照路径类似于：

```text
Btrfs Top-level
├── @
├── @home
└── @snapshots
    ├── 273
    │   └── snapshot
    ├── 274
    │   └── snapshot
    └── 275
        └── snapshot
```

注意，这里的目录结构是从 Btrfs 顶层子卷观察到的。

这意味着：

- 根文件系统 `@` 是一个独立子卷；
- 用户数据 `@home` 是另一个独立子卷；
- Snapper 管理的快照存放在 `@snapshots` 中。

理解这一点，是后续恢复操作的基础。

## 二、故障发生：第一次尝试使用 Snapper 回滚

本次故障发生在更新 Dux 桌面相关软件包之后。

更新前后，Snapper 自动生成了一组快照：

- 更新前：273
- 更新后：275

重启之后，Niri 无法正常启动，但系统仍然能够进入 TTY。

既然之前已经配置了 Snapper，那么直接恢复更新前的快照似乎是最合理的选择。

### 1. Snapper 无法识别回滚模式

首先执行：

```bash
sudo snapper rollback 273
```

然而，命令并没有正常执行，而是返回了下面的错误：

```text
Cannot detect ambit since default subvolume is unknown.
This can happen if the system was not set up for rollback.
The ambit can be specified manually using the --ambit option.
```

报错的大意是：

Snapper 无法确定当前系统使用的回滚模式，因为它无法识别默认子卷。

这里涉及 Snapper 的 `ambit` 概念。它用于指定回滚操作所采用的系统布局和工作模式。

根据当前系统的配置，我尝试显式指定 classic 模式：

```bash
sudo snapper --ambit classic rollback 273
```

这一次，命令执行成功。

Snapper 完成了回滚操作，并生成了新的快照：

- 280：当前系统的备份快照；
- 281：由目标快照 273 创建的可写回滚快照。

同时，Snapper 将 Btrfs 的默认子卷切换到了新的快照 281。

从命令执行结果来看，一切似乎都很正常。

### 2. 重启后，系统依然没有恢复

执行完回滚操作之后，我重新启动了系统。

然而，问题并没有消失。

系统仍然进入更新后的故障状态，桌面环境依然无法正常启动。

这就有点奇怪了：Snapper 明明已经成功创建了回滚快照，为什么重启之后还是进入原来的系统？

为了弄清楚实际启动的根文件系统，我检查了当前挂载信息：

```bash
findmnt -no SOURCE,OPTIONS /
```

结果显示，根文件系统依然挂载在原来的 `@` 子卷上，`subvolid` 也没有切换到预期的回滚快照。

这说明：

**Snapper 的回滚操作已经完成，但系统启动时并没有使用新的回滚子卷。**

问题很可能出在启动配置上。

## 三、根因分析：为什么 Snapper 回滚没有生效？

这是整个故障排查过程中最关键的一步。

首先，需要理解 Snapper 回滚和 Btrfs 默认子卷之间的关系。

### 1. Btrfs 默认子卷是什么？

Btrfs 允许一个文件系统包含多个子卷（Subvolume）。

每个子卷都可以拥有独立的目录树，并且可以通过快照机制创建其他子卷。

除此之外，Btrfs 还支持设置一个默认子卷（Default Subvolume）。

当挂载 Btrfs 文件系统时，如果没有显式指定 `subvol=` 或 `subvolid=`，系统通常会使用默认子卷。

例如：

```bash
sudo btrfs subvolume get-default /
```

可以查看当前文件系统的默认子卷。

而 Snapper 在执行 classic 模式的回滚操作时，会通过创建可写快照并调整默认子卷等操作，实现系统状态切换。

问题就在于：

**修改默认子卷，并不意味着所有挂载操作都会自动使用新的默认子卷。**

如果启动配置显式指定了子卷路径，那么默认子卷就不再决定这次挂载使用哪个子卷。

### 2. systemd-boot 启动参数写死了子卷路径

检查 systemd-boot 的启动项：

```bash
cat /boot/loader/entries/*.conf
```

发现内核启动参数中包含：

```text
rootflags=subvol=@
```

这个参数非常关键。

它告诉早期启动环境，在挂载根文件系统时使用 Btrfs 的 `@` 子卷。

也就是说，即使 Snapper 已经将默认子卷切换到了快照 281，启动过程依然会按照 `rootflags=subvol=@` 挂载原来的根子卷。

因此，默认子卷的变化并没有达到预期效果。

### 3. /etc/fstab 同样指定了根子卷

继续检查：

```bash
cat /etc/fstab
```

发现根文件系统的挂载配置同样指定了：

```text
UUID=<ROOT_UUID> / btrfs rw,...,subvol=/@ 0 0
```

这进一步说明，系统配置始终以 `@` 作为根文件系统的目标子卷。

需要注意的是，`rootflags=` 主要影响 initramfs 阶段的根文件系统挂载，而 `/etc/fstab` 则负责系统启动后相应文件系统的挂载配置。两者处于不同的启动环节，但都可能影响最终的挂载行为。

至此，问题已经基本明确：

1. Snapper 成功创建了回滚快照；
2. Btrfs 默认子卷已经发生变化；
3. systemd-boot 启动参数仍然显式指定 `subvol=@`；
4. 系统启动时仍然使用原来的根子卷。

因此，所谓的回滚失效，并不是 Snapper 没有完成操作，而是启动配置没有切换到新的回滚目标。

## 四、二次踩坑：错误的快照路径导致根文件系统无法挂载

既然已经找到原因，接下来的思路也很直接：

将启动参数和 `/etc/fstab` 中的 `subvol=@` 修改为回滚快照的实际路径。

根据之前的子卷布局，快照 281 的路径应该是：

```text
@snapshots/281/snapshot
```

然而，当时在修改配置时，我错误地将其写成了：

```text
@/.snapshots/281/snapshot
```

这两个路径看起来很相似，实际上却完全不同。

前者位于 Btrfs 顶层的 `@snapshots` 子卷中，后者则假设快照位于根子卷 `@` 内部。

由于当前系统采用的是独立子卷布局，后者并不存在。

### 1. 系统无法挂载根文件系统

修改配置并重启后，系统不再是桌面环境启动失败，而是直接无法挂载根文件系统。

启动过程中出现：

```text
[FAILED] Failed to mount /sysroot.
[DEPEND] Dependency failed for Initrd Root File System.
```

这意味着 initramfs 在早期启动阶段无法按照指定路径挂载根文件系统。

由于根文件系统无法正常挂载，系统自然也无法继续完成启动流程。

### 2. Emergency Mode 也无法正常进入

按照常规思路，本来可以进入 Emergency Mode 修复配置。

但这次又遇到了两个问题：

- root 账户处于锁定状态，无法通过 root 密码登录；
- systemd-boot 禁用了启动项编辑功能。

尝试通过启动菜单修改内核参数时，出现：

```text
Entry does not support editing the command line.
```

至此，系统自身已经没有可用的修复入口。

继续尝试在线修复显然没有意义。

**必须借助外部启动介质进入系统文件所在的 Btrfs 文件系统。**

## 五、Live USB 救援：重新建立标准 @ 根子卷

最终，我选择使用 Arch Linux Live USB 启动，直接从 Btrfs 文件系统层面恢复系统。

这次没有继续尝试修改启动参数来指向快照，而是换了一种更稳妥的思路：

**将更新前的快照重新克隆为标准的 `@` 子卷。**

这样就不需要改变原有的启动路径，systemd-boot 和 `/etc/fstab` 都可以继续使用 `subvol=@`。

以下是经过脱敏整理的主要操作步骤。

### 1. 挂载 Btrfs 顶层子卷

首先进入 Arch Linux Live 环境。

创建挂载目录：

```bash
mkdir -p /mnt
```

挂载 Btrfs 文件系统的顶层子卷：

```bash
mount -o subvolid=5 /dev/<ROOT_PART> /mnt
```

这里使用 `subvolid=5`，是为了直接访问 Btrfs 的顶层目录，而不是默认的根子卷。

查看当前子卷布局：

```bash
ls -l /mnt
```

确认能够看到：

```text
@
@home
@snapshots
```

然后检查目标快照中的系统配置：

```bash
cat /mnt/@snapshots/281/snapshot/etc/fstab
```

这里需要确认快照中的 `/etc/fstab` 仍然保留原来的根子卷挂载配置：

```text
UUID=<ROOT_UUID> / btrfs rw,...,subvol=/@ 0 0
```

这是非常重要的一步。

如果快照内部的配置已经被修改，那么直接恢复它可能会把错误配置一并带回来。

### 2. 备份原来的 @ 子卷

确认目标快照可用之后，先保留当前故障系统。

```bash
mv /mnt/@ /mnt/@.broken
```

这样，原来的 `@` 就被重命名为 `@.broken`。

需要说明的是，这里并不是删除旧系统，而是保留它，以便后续排查问题或者恢复其中的文件。

执行之前，必须确认原来的根子卷没有被挂载或被其他进程占用。

### 3. 将快照克隆为新的 @ 子卷

接下来，将快照 281 克隆为新的根子卷：

```bash
btrfs subvolume snapshot \
    /mnt/@snapshots/281/snapshot \
    /mnt/@
```

这里使用的是普通的 `btrfs subvolume snapshot`，而不是带有 `-r` 参数的只读快照创建命令。

因此，新创建的 `@` 是一个可写子卷。

此时，文件系统中的结构变成：

```text
Btrfs Top-level
├── @
├── @.broken
├── @home
└── @snapshots
    ├── 273
    │   └── snapshot
    ├── 280
    │   └── snapshot
    └── 281
        └── snapshot
```

新 `@` 的内容来自更新前的回滚快照。

而原来的故障系统仍然完整保留在 `@.broken` 中。

### 4. 恢复 systemd-boot 启动参数

由于新的根子卷已经恢复为标准的 `@`，原来的启动参数也应该保持一致。

首先挂载 EFI 分区：

```bash
mkdir -p /mnt/boot
mount /dev/<EFI_PART> /mnt/boot
```

检查启动项：

```bash
cat /mnt/boot/loader/entries/*.conf
```

确认 `options` 行中的根子卷参数为：

```text
rootflags=subvol=@
```

如果之前修改过启动项，需要将其恢复。

例如：

```bash
sed -i 's|rootflags=subvol=[^ ]*|rootflags=subvol=@|g' \
    /mnt/boot/loader/entries/*.conf
```

注意，这个命令会修改匹配到的所有启动项。实际操作时，应先检查配置文件，确认修改范围，避免误改其他启动项。

### 5. 设置新的默认子卷

为了让 Btrfs 的默认子卷状态也与新的根子卷保持一致，可以将新 `@` 设置为默认子卷。

先获取新子卷的 ID：

```bash
SUBVOL_ID=$(btrfs subvolume list /mnt | awk '$NF=="@"{print $2}')
```

查看结果：

```bash
echo "New @ subvolid: $SUBVOL_ID"
```

确认输出的是新 `@` 对应的子卷 ID 后，再执行：

```bash
btrfs subvolume set-default "$SUBVOL_ID" /mnt
```

这里需要特别强调：

由于 systemd-boot 仍然显式指定了 `rootflags=subvol=@`，设置默认子卷并不是本次恢复成功的必要条件。

这一步主要是为了让 Btrfs 的默认子卷状态与当前根子卷保持一致，避免后续在没有显式指定子卷的挂载场景中产生混淆。

### 6. 卸载并重启

所有配置检查完成之后，执行：

```bash
sync
umount /mnt/boot
umount /mnt
reboot
```

重新启动时，拔掉 Live USB，进入原来的 Arch Linux 启动项。

这一次，系统终于正常启动。

Niri 桌面环境恢复，Dux 相关组件也回到了更新前的正常状态。

至此，整个系统救援过程结束。

---

## 六、事后复盘：这次事故真正教会了我什么？

回头看，这次问题并不是某一个命令使用错误那么简单，而是几个系统机制之间的关系没有完全理清。

下面总结几个值得记住的地方。

### 1. Btrfs 默认子卷不等于实际启动使用的子卷

这是本次事故最重要的教训。

Btrfs 默认子卷只是文件系统在没有显式指定子卷时使用的默认目标。

一旦启动参数中出现：

```text
rootflags=subvol=@
```

系统就会按照指定路径挂载根文件系统，而不会因为默认子卷发生变化就自动切换到其他子卷。

因此，使用 Snapper 回滚之前，必须检查实际的启动配置。

不能只看 Snapper 是否成功，也不能只看 Btrfs 默认子卷是否发生变化。

### 2. Btrfs 子卷布局必须提前搞清楚

不同的 Btrfs 安装方案可能采用完全不同的子卷组织方式。

例如：

**独立子卷布局：**

```text
Btrfs Top-level
├── @
├── @home
└── @snapshots
```

**嵌套目录布局：**

```text
Btrfs Top-level
└── @
    ├── home
    └── .snapshots
```

这两种布局的快照路径并不相同。

对于我的系统，正确路径是：

```text
@snapshots/281/snapshot
```

而不是：

```text
@/.snapshots/281/snapshot
```

在修改启动参数之前，最好先通过下面的命令确认实际子卷结构：

```bash
sudo btrfs subvolume list /
```

如果需要观察文件系统顶层的完整结构，则应该先挂载 `subvolid=5`。

### 3. 快照恢复不只是恢复文件

很多人第一次接触 Snapper 时，容易将快照理解成普通的文件备份。

但对于根文件系统而言，恢复快照还涉及：

- 根子卷的实际位置；
- 子卷是否可写；
- 启动加载器的内核参数；
- initramfs 的根文件系统挂载过程；
- `/etc/fstab` 中的挂载配置。

如果这些配置之间不一致，即使快照本身完全正常，也可能无法成功启动。

因此，系统快照方案必须与启动配置一起设计，而不是只安装 Snapper 就认为已经具备完整的系统回滚能力。

### 4. 不要轻易放弃 Live USB

这次事故中，Live USB 是最终能够恢复系统的关键。

当根文件系统无法挂载、Emergency Mode 又无法使用时，外部启动介质提供了一个独立于原系统的修复环境。

它可以让我们：

- 直接访问 Btrfs 顶层子卷；
- 检查和修改系统文件；
- 创建、删除或重命名子卷；
- 修复引导配置；
- 恢复原来的系统状态。

因此，建议平时就准备一个可用的 Arch Linux Live USB。

同时，不要过度依赖系统内部的 Emergency Mode 或启动菜单编辑功能。

### 5. 系统更新前，应该确认快照真的可用

这次更新前虽然已经生成了快照，但我此前并没有完整验证整个恢复流程。

快照存在，并不代表系统一定能够通过它成功启动。

今后更新桌面组件或者系统关键软件包之前，我会更加注意：

- 确认更新前快照已经生成；
- 检查 Snapper 快照目录是否正常挂载；
- 确认目标快照可以访问；
- 明确当前系统的根子卷布局；
- 确认 systemd-boot 的启动参数；
- 保留可用的 Live USB。

对于容易影响图形环境、启动流程和系统服务的更新，尤其需要谨慎。

---

## 七、如果重新设计，我会怎样配置这套回滚方案？

经历这次事故之后，我认为有必要重新审视当前的 Btrfs + Snapper 配置。

对于已经明确使用 `subvol=@` 作为根文件系统挂载目标的系统，至少应该明确两种不同的恢复策略。

**方案 A：将目标快照恢复为标准 @ 子卷**

即本文最终采用的方案：

1. 使用 Live USB 启动；
2. 挂载 Btrfs 顶层子卷；
3. 保留原来的故障子卷；
4. 将目标快照克隆为新的 `@`；
5. 检查启动参数与 `/etc/fstab`；
6. 重启验证。

优点是无需改变原有根子卷挂载路径，启动配置也比较容易保持一致。

缺点是需要外部救援环境，且操作过程中必须谨慎处理原有子卷。

**方案 B：直接从快照子卷启动**

保留原来的 `@`，将启动参数修改为目标快照的实际路径，例如：

```text
rootflags=subvol=@snapshots/281/snapshot
```

同时需要检查快照中的 `/etc/fstab`、initramfs 挂载逻辑和其他相关配置，确保它们与新的根子卷路径一致。

这种方式不需要立即替换原有 `@`，但对启动配置和子卷路径的准确性要求更高。

对于当前这套系统，我更倾向于方案 A。

它的恢复逻辑比较直接，也更容易与现有的启动配置保持一致。

---

## 结语

这次 Arch Linux 更新事故，最终以 Live USB 救援成功告终。

从最开始认为只需要执行一条 `snapper rollback`，到后来逐步排查 Btrfs 子卷布局、systemd-boot 启动参数和 initramfs 挂载失败，我算是真正把这几个原本分散的知识点串联了起来。

以前配置 Btrfs 和 Snapper 时，我更多关注的是如何创建快照、如何恢复文件。

而这次经历让我意识到：

**一个真正可靠的系统快照方案，不仅要能够保存系统状态，还必须保证在发生故障时，启动流程能够正确地使用恢复后的系统。**

最后，记录一条我认为最值得记住的经验：

> 当 systemd-boot 的启动参数显式指定 `rootflags=subvol=@` 时，修改 Btrfs 默认子卷并不会自动切换根文件系统。对于这种布局，使用 Live USB 将可用快照恢复为标准的 `@` 子卷，是一种直接且容易验证的救援方案。

这次折腾虽然浪费了不少时间，但也算是一次很有价值的 Linux 系统管理实践。

至少，下次再遇到类似问题，我应该不会再对着 `snapper rollback` 的成功提示发愣了。
